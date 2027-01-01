import { installedSkill } from '../../shared/production/training.ts'
import { artifact } from '../../shared/artifacts.ts'
import type { End } from '../../shared/contracts.ts'
import { teamUpdate } from '../../shared/teamUpdate.ts'
import type { Task } from './types.ts'

type Cursor = {
  completion?: SessionCompletion
  offset: number
  commands: Set<string>
  terminal?: 'error' | 'turn.completed'
}
export type ConnectionState =
  | { phase: 'connecting' | 'reading' | 'retrying'; failures: number }
  | { phase: 'finished'; end: End }
  | { phase: 'canceled' }
type Event =
  { type: 'opened' | 'progress' | 'disconnect' | 'retry' | 'cancel' } | { type: 'end'; end: End }

export function transition(state: ConnectionState, event: Event): ConnectionState {
  if (state.phase === 'finished' || state.phase === 'canceled') return state
  if (event.type === 'cancel') return { phase: 'canceled' }
  if (event.type === 'disconnect' && state.phase !== 'retrying')
    return { phase: 'retrying', failures: state.failures + 1 }
  if (state.phase === 'retrying' && event.type === 'retry')
    return { phase: 'connecting', failures: state.failures }
  if (state.phase === 'connecting' && event.type === 'opened')
    return { phase: 'reading', failures: state.failures }
  if (state.phase === 'reading') {
    if (event.type === 'progress') return { phase: 'reading', failures: 0 }
    if (event.type === 'end') return { phase: 'finished', end: event.end }
  }
  return state
}

export type SessionCompletion = 'checked' | 'answered'
type Receiver = {
  write: (
    line: string,
    plan: Task['plan'],
    timestamp?: number,
    steerable?: boolean,
    started?: boolean,
  ) => void
  status: (message: string) => void
  finish: (end: End, completion?: SessionCompletion) => void
}

// A cursor belongs to one journal, across all its HTTP responses. Only a
// complete record accepted by the transcript decoder advances it.
function accept(line: string, cursor: Cursor, receiver: Receiver): End | 'duplicate' | 'progress' {
  const event = JSON.parse(line)
  if (event?.type === 'end') {
    if (
      !['completed', 'failed', 'stopped', 'interrupted', 'paused'].includes(event.outcome) ||
      (event.outcome === 'paused' &&
        (!event.resumable || !['manual', 'shutdown'].includes(event.pauseReason))) ||
      typeof event.resumable !== 'boolean' ||
      cursor.terminal !== (event.outcome === 'completed' ? 'turn.completed' : 'error')
    )
      throw Error('Invalid Codex completion.')
    return event
  }
  // The runner can append one unnumbered error after an interrupted journal.
  if (event?.type !== 'error' || event.seq !== undefined) {
    if (!Number.isSafeInteger(event?.seq) || event.seq < 0 || event.seq > cursor.offset)
      throw Error('Invalid Codex event sequence.')
    if (event.seq < cursor.offset) return 'duplicate'
  }
  if (
    event.type === 'turn.completed' &&
    !event.verification &&
    !event.verificationGap &&
    !cursor.commands.size &&
    (event.sessionCompletion === 'answered' ||
      (event.sessionCompletion === 'checked' && event.sessionReview === 'passed'))
  )
    cursor.completion = event.sessionCompletion
  if (cursor.terminal) throw Error('Unexpected record after turn completion.')
  const timestamp = event.timestamp === undefined ? undefined : Date.parse(event.timestamp)
  if (timestamp !== undefined && !Number.isFinite(timestamp))
    throw Error('Invalid Codex timestamp.')
  switch (event.type) {
    case 'skill.installed':
      installedSkill.parse(event.skill)
      break
    case 'artifact.saved':
      artifact.parse(event.artifact)
      break
    case 'team.update':
      if (!teamUpdate.safeParse(event.update).success) throw Error('Invalid Team update.')
      break
    case 'turn.steered':
      if (
        (event.blockerId !== undefined &&
          !teamUpdate.shape.id.safeParse(event.blockerId).success) ||
        typeof event.requestId !== 'string' ||
        typeof event.text !== 'string' ||
        !event.text.trim()
      )
        throw Error('Invalid steering receipt.')
      break
    case 'thread.started':
    case 'turn.started':
    case 'turn.completed':
      break
    case 'error':
      if (typeof event.message !== 'string') throw Error('Invalid Codex failure.')
      break
    case 'command.delta':
    case 'agent_message.delta':
      if (event.type === 'command.delta' && !cursor.commands.has(event.item_id))
        throw Error('No matching command.')
      if (typeof event.delta !== 'string' || typeof event.item_id !== 'string' || !event.item_id)
        throw Error('Invalid Codex delta.')
      break
    case 'item.started':
    case 'item.completed':
      if (
        typeof event.item?.id !== 'string' ||
        !event.item.id ||
        !['agent_message', 'command_execution', 'file_change', 'mcp_tool_call'].includes(
          event.item.type,
        ) ||
        (event.item.text != null && typeof event.item.text !== 'string')
      )
        throw Error('Invalid Codex item.')
      break
    case 'plan':
      if (
        !Array.isArray(event.steps) ||
        !event.steps.every(
          (s: NonNullable<Task['plan']>[number]) =>
            typeof s?.step === 'string' && typeof s.status === 'string',
        )
      )
        throw Error('Invalid Codex plan.')
      break
    default:
      throw Error('Unknown Codex event.')
  }
  receiver.write(
    line,
    event.type === 'plan' ? event.steps : undefined,
    timestamp,
    event.type === 'turn.started' && event.steerable === true,
    event.type === 'turn.started',
  )
  if (event.type === 'item.started' && event.item.type === 'command_execution')
    cursor.commands.add(event.item.id)
  if (event.type === 'item.completed') cursor.commands.delete(event.item.id)
  if (event.type === 'turn.completed' || event.type === 'error') cursor.terminal = event.type
  cursor.offset++
  return 'progress'
}

export function readJournal(
  open: (offset: number, signal: AbortSignal) => Promise<Response>,
  receiver: Receiver,
  idleMs = 90000,
) {
  const cursor: Cursor = { offset: 0, commands: new Set() }
  let state: ConnectionState = { phase: 'connecting', failures: 0 }
  let timer: ReturnType<typeof setTimeout>
  let active: AbortController | undefined
  function move(event: Event) {
    state = transition(state, event)
    return state
  }
  async function connect() {
    const controller = new AbortController()
    active = controller
    const { signal } = controller
    let reader: ReadableStreamDefaultReader<string> | undefined
    // A quiet tool may outlive the transport. Reattach only to its journal.
    function watch() {
      clearTimeout(timer)
      timer = setTimeout(() => controller.abort(), idleMs)
    }
    watch()
    try {
      const res = await open(cursor.offset, signal)
      signal.throwIfAborted()
      if (!res.ok || !res.body) throw Error('Local runner returned HTTP ' + res.status + '.')
      reader = res.body
        .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }), { signal })
        .getReader()
      move({ type: 'opened' })
      let pending = ''
      for (;;) {
        const { value, done } = await reader.read()
        signal.throwIfAborted()
        if (done) throw Error('Event stream disconnected.')
        const lines = (pending + value).split('\n')
        pending = lines.pop()!
        if (pending.length > 12000000) throw Error('Invalid Codex record length.')
        for (const line of lines) {
          if (!line.trim()) continue
          signal.throwIfAborted()
          const result = accept(line, cursor, receiver)
          if (result === 'duplicate') continue
          if (result === 'progress') {
            move({ type: 'progress' })
            watch()
          } else {
            move({ type: 'end', end: result })
            receiver.finish(result, cursor.completion)
            return
          }
        }
      }
    } catch (error) {
      const next = move({ type: 'disconnect' })
      if (next.phase !== 'retrying') return
      const delay = Math.min(30, 2 ** Math.min(next.failures - 1, 5))
      const issue = signal.aborted
        ? 'No events received.'
        : error instanceof SyntaxError
          ? 'Invalid event data.'
          : error instanceof Error
            ? error.message
            : 'Lost connection.'
      receiver.status(
        issue +
          ' The run may still be active. Reconnecting to Codex in ' +
          delay +
          's. Check the local service before starting another run.',
      )
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (move({ type: 'retry' }).phase === 'connecting') void connect()
      }, delay * 1000)
    } finally {
      if (state.phase !== 'retrying') clearTimeout(timer)
      controller.abort()
      void reader?.cancel().catch(() => {})
    }
  }
  void connect()
  return () => {
    move({ type: 'cancel' })
    clearTimeout(timer)
    active?.abort()
  }
}

export class UnconfirmedLaunch extends Error {
  readonly requestId: string
  constructor(requestId: string) {
    super(
      'Could not confirm Codex launch ' +
        requestId +
        '. Check the local runner before starting another turn.',
    )
    this.requestId = requestId
  }
}

// A lost acknowledgement does not tell us whether the process was admitted.
// Probe the journal by the original request ID. Never post another launch.
export async function confirmLaunch(
  requestId: string,
  launch: () => Promise<{ id: string }>,
  probe: (requestId: string, signal: AbortSignal) => Promise<Response>,
) {
  try {
    return await launch()
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof SyntaxError)) throw error
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await probe(requestId, controller.signal)
      if (response.ok && response.headers.get('content-type')?.startsWith('application/x-ndjson'))
        return { id: requestId }
    } catch {
      // No positive acknowledgement. Leave the work untouched.
    } finally {
      clearTimeout(timer)
      controller.abort()
    }
    throw new UnconfirmedLaunch(requestId)
  }
}
