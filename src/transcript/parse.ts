import { gapReason, verificationGap } from '../../shared/verificationGap.ts'
import { installedSkill } from '../../shared/production/training.ts'
import { artifact } from '../../shared/artifacts.ts'
import type { Agent, Entry, Stage } from '../tasks/types.ts'
import { teamUpdate } from '../../shared/teamUpdate.ts'
import { failedTool } from '../../shared/review.ts'

type RecordValue = Record<string, unknown>
function object(value: unknown): RecordValue {
  return value && typeof value === 'object' ? (value as RecordValue) : {}
}
function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
function describe(value: unknown) {
  return (str(value) || JSON.stringify(value, null, 2) || '').slice(0, 24000)
}
function patch(before: string, after: string) {
  return [
    before &&
      before
        .split('\n')
        .map((l) => '-' + l)
        .join('\n'),
    after &&
      after
        .split('\n')
        .map((l) => '+' + l)
        .join('\n'),
  ]
    .filter(Boolean)
    .join('\n')
}
// Item IDs identify a completion, never a path or a particular patch body.
// Imported logs may begin mid-turn. Live decoding reuses this state across lines.
export function patchJournal() {
  const completed = new Set<string>()
  let phase: 'open' | 'closed' = 'open'
  return {
    boundary(type: unknown) {
      if (type === 'turn.started' || type === 'task_started') {
        if (phase === 'closed') completed.clear()
        phase = 'open'
      } else if (
        type === 'turn.completed' ||
        type === 'turn.failed' ||
        type === 'error' ||
        type === 'task_complete'
      ) {
        phase = 'closed'
      }
    },
    accept(id: string, final = true) {
      if (phase === 'closed' || (id && completed.has(id))) return false
      if (id && final) completed.add(id)
      return true
    },
  }
}

export function parseTranscript(input: string, patches = patchJournal()) {
  const entries: Entry[] = []
  const started = new Map<string, { index: number; type: unknown }>()
  let agent: Agent = 'Codex',
    stage: Stage = 'Planning',
    skipped = 0
  function add(kind: Entry['kind'], text: string, detail?: string, time?: string) {
    if (!text.trim()) return
    entries.push({ kind, text: text.slice(0, 64000), detail, time })
    if (kind === 'diff') stage = 'Building'
    if (kind === 'tool' && /test|vitest|jest|pytest/i.test(text)) stage = 'Testing'
  }
  function call(name: string, args: unknown, callId = '') {
    let data = object(args)
    if (typeof args === 'string') {
      try {
        data = object(JSON.parse(args))
      } catch {
        /* raw patch */
      }
    }
    const file = str(data.file_path) || str(data.path)
    if (file && ['Edit', 'Write'].includes(name)) {
      add('diff', file, patch(str(data.old_string), str(data.new_string) || str(data.content)))
    } else if (name === 'apply_patch') {
      const raw = (str(data.input) || str(data.patch) || str(args)).replace(/\r\n/g, '\n').trimEnd()
      if (
        !raw.endsWith('\n*** End Patch') ||
        !/^\*\*\* (?:Add|Update|Delete) File: \S/m.test(raw)
      ) {
        skipped++
        return
      }
      if (!patches.accept(callId)) return
      for (const section of raw.split(/^\*\*\* (?:Add|Update|Delete) File: /m).slice(1)) {
        const [path, ...lines] = section.replace(/\n$/, '').split('\n')
        add('diff', path, lines.filter((l) => !l.startsWith('***')).join('\n'))
      }
    } else {
      const command = str(data.command) || str(data.cmd)
      add('tool', command ? 'Run  ' + command : [name, file].join('  '), describe(args))
    }
  }
  function message(data: RecordValue, time?: string) {
    const role = data.role === 'user' ? 'user' : 'assistant'
    if (typeof data.content === 'string') add(role, data.content, undefined, time)
    if (Array.isArray(data.content))
      for (const value of data.content) {
        const part = object(value)
        if (part.type === 'tool_use') call(str(part.name), part.input)
        else if (part.type === 'tool_result') add('tool', 'Tool output', describe(part.content))
        else if (['text', 'input_text', 'output_text'].includes(str(part.type)))
          add(role, str(part.text), undefined, time)
      }
  }
  for (const line of input.split(/\r?\n/)) {
    if (!line.trim()) continue
    let event: RecordValue
    try {
      event = object(JSON.parse(line))
    } catch {
      skipped++
      continue
    }
    const time = str(event.timestamp)
    const item = object(event.item),
      payload = object(event.payload)
    const type = event.type
    patches.boundary(type === 'event_msg' ? payload.type : type)
    const phase = event.sessionReview
    const cycle = Number.isSafeInteger(event.cycle) ? ' · Cycle ' + event.cycle : ''
    if (type === 'turn.started' && (phase === 'reviewing' || phase === 'correcting')) {
      started.clear()
      stage = phase === 'reviewing' ? 'Testing' : 'Building'
      entries.push({
        kind: 'status',
        sessionReview: phase,
        time,
        text:
          (phase === 'reviewing'
            ? 'Independent review · Read only'
            : 'Addressing review findings · Workspace write') + cycle,
      })
      continue
    }
    if (
      type === 'turn.completed' &&
      phase === 'passed' &&
      event.sessionCompletion === 'checked' &&
      !event.verification &&
      !event.verificationGap
    ) {
      stage = 'Review'
      entries.push({
        kind: 'status',
        sessionReview: phase,
        time,
        text: 'Independent review passed' + cycle,
      })
      continue
    }
    if (
      type === 'error' &&
      (phase === 'blocked' || phase === 'failed' || phase === 'stopped' || phase === 'stalled')
    ) {
      stage = 'Review'
      const title = {
        blocked: 'Review blocked',
        failed: 'Review failed',
        stopped: 'Review stopped',
        stalled: 'Review stalled',
      }[phase]
      entries.push({
        kind: 'status',
        sessionReview: phase,
        time,
        reviewRetry: !!event.reviewRetry,
        text: title + cycle + '. ' + str(event.message),
      })
      continue
    }
    if (type === 'assistant' || type === 'user') {
      agent = 'Claude'
      message(object(event.message), time)
    } else if (type === 'skill.installed') {
      const skill = installedSkill.safeParse(event.skill)
      if (skill.success)
        entries.push({
          kind: 'status',
          time,
          text: 'Installed ' + skill.data.name + ' · ' + skill.data.scope,
          skill: skill.data,
        })
      else skipped++
    } else if (type === 'artifact.saved') {
      const file = artifact.safeParse(event.artifact)
      if (file.success)
        entries.push({
          kind: 'status',
          text: 'Artifact · ' + file.data.name,
          time,
          artifact: file.data,
        })
      else skipped++
    } else if (type === 'team.update') {
      const note = teamUpdate.safeParse(event.update)
      if (note.success)
        entries.push({ kind: 'status', text: note.data.body, time, teamUpdate: note.data })
      else skipped++
    } else if (type === 'turn.steered' && str(event.text).trim()) {
      entries.push({
        kind: 'user',
        text: str(event.text).slice(0, 16000),
        time,
        steeringId: str(event.requestId),
        blockerId: teamUpdate.shape.id.safeParse(event.blockerId).data,
      })
    } else if (type === 'result') {
      agent = 'Claude'
      stage = 'Review'
      if (str(event.result) !== entries.at(-1)?.text) add('assistant', str(event.result))
    } else if (type === 'response_item') {
      if (payload.type === 'message' && ['assistant', 'user'].includes(str(payload.role)))
        message(payload, time)
      if (payload.type === 'function_call' || payload.type === 'custom_tool_call')
        call(str(payload.name), payload.arguments ?? payload.input, str(payload.call_id))
      if (payload.type === 'function_call_output')
        add('tool', 'Tool output', describe(payload.output))
    } else if (type === 'item.completed' || type === 'item.started') {
      const itemId = str(item.id)
      // Starts contain no applied changes. They must not reserve a tool slot
      // that could later replace an unrelated intervening command.
      if (item.type === 'file_change') {
        if (type === 'item.started') continue
        const changes = Array.isArray(item.changes) ? item.changes.map(object) : []
        if (failedTool(item)) {
          if (!patches.accept(itemId)) continue
          const paths = changes.map((c) => str(c.path)).filter(Boolean)
          entries.push({
            kind: 'status',
            text: ['File change ' + (str(item.status) || 'unconfirmed'), ...paths]
              .join(' · ')
              .slice(0, 64000),
            detail: 'No patch was applied. Check the working tree before accepting this delivery.',
            toolState: 'output-error',
            time,
          })
          continue
        }
        const valid = changes.filter((c) => {
          if (!str(c.path).trim() || /[\r\n\0]/.test(str(c.path))) return false
          if (c.diff != null && typeof c.diff !== 'string') return false
          return !!str(c.diff).trim() || ['add', 'update', 'delete'].includes(str(c.kind))
        })
        // An entirely malformed record cannot consume a later valid completion.
        if (!patches.accept(itemId, valid.length > 0)) continue
        for (const change of valid)
          add('diff', str(change.path), str(change.diff) || str(change.kind), time || undefined)
        if (!valid.length || valid.length !== changes.length) {
          skipped += Math.max(1, changes.length - valid.length)
          add(
            'status',
            'Incomplete file change. Check the working tree before review.',
            undefined,
            time,
          )
        }
        continue
      }
      const pending = started.get(itemId)
      const count = entries.length
      if (item.type === 'agent_message')
        add(
          'assistant',
          phase === 'reviewing' ? reviewText(str(item.text), false) : str(item.text),
          undefined,
          time,
        )
      if (item.type === 'command_execution')
        add('tool', 'Run  ' + str(item.command), str(item.aggregated_output) || str(item.status))
      if (item.type === 'mcp_tool_call') call(str(item.tool), item.result ?? item.arguments)
      if (type === 'item.started' && itemId && entries[count]?.kind === 'tool')
        started.set(itemId, { index: count, type: item.type })
      if (type === 'item.completed' && pending && pending.type === item.type) {
        started.delete(itemId)
        const first = entries[pending.index]
        const final = entries[count]
        if (
          first?.kind === 'tool' &&
          final?.kind === 'tool' &&
          entries.length === count + 1 &&
          (item.type === 'command_execution' || first.text === final.text)
        ) {
          if (item.type === 'command_execution' && !str(item.command).trim())
            final.text = first.text
          entries[pending.index] = entries.pop()!
        }
      }
    } else if (type === 'turn.completed' || payload.type === 'task_complete') {
      if (event.verification === 'unconfirmed') {
        const reason = verificationGap.safeParse(event.verificationGap).data
        const blocked = phase === 'blocked' && str(event.message)
        entries.push({
          kind: 'status',
          ...(blocked && { sessionReview: 'blocked' }),
          verificationGap: reason ?? 'unchecked',
          text:
            blocked && !reason
              ? blocked
              : 'Behavioral verification incomplete. ' + gapReason[reason ?? 'unchecked'],
        })
      }
      stage = 'Review'
    } else if (type === 'turn.started' || payload.type === 'task_started') {
      started.clear()
      if (event.verification === 'checking')
        add('status', 'Checking the latest changes and unresolved test failures')
      stage = event.verification === 'checking' ? 'Testing' : 'Planning'
    } else if (type === 'turn.failed' || type === 'error' || type === 'task_complete') {
      add('status', str(event.message) || describe(event.error))
      stage = 'Review'
    } else if (event.role === 'assistant' || event.role === 'user') message(event, time)
  }
  return { entries, agent: agent as Agent, stage: stage as Stage, skipped }
}

// This is a display projection only. Keep the complete reviewer event for
// verification and hide partial protocol prefixes between stream chunks.
export function reviewText(text: string, streaming: boolean) {
  const newline = text.lastIndexOf('\n', text.trimEnd().length)
  if (newline < 0) return text
  const suffix = text.slice(newline + 1).trim()
  if (
    /^Lesson:\s*(?:none|\{.*\})$/.test(suffix) ||
    (streaming && ('Lesson:'.startsWith(suffix) || suffix.startsWith('Lesson:')))
  )
    return text.slice(0, newline).trimEnd()
  return text
}
