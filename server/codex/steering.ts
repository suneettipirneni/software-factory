import { isSocial, type TeamUpdate } from '../../shared/teamUpdate.ts'

// Keep receipts for the lifetime of a steered job so an HTTP
// retry cannot silently deliver the same instruction twice.
export class UnconfirmedSteer extends Error {}

type Pending = {
  phase: 'sending' | 'uncertain'
  key: string
  text: string
  blockerId?: string
  accepted?: () => void
  timer: ReturnType<typeof setTimeout>
  resolve: () => void
  reject: (error: Error) => void
}
type State = { phase: 'ready' | 'closed' } | Pending

export function steering(
  threadId: string,
  expectedTurnId: string,
  send: (data: object) => void,
  record: (event: object) => boolean,
  timeoutMs = 15000,
) {
  let state: State = { phase: 'ready' }
  type Blocker = { phase: 'clear' } | { phase: 'waiting'; id: string }
  let blocker: Blocker = { phase: 'clear' }
  function observeNote(note: Pick<TeamUpdate, 'id' | 'kind'>) {
    if (state.phase === 'closed' || isSocial(note)) return
    blocker = note.kind === 'blocker' ? { phase: 'waiting', id: note.id } : { phase: 'clear' }
  }
  const receipts = new Map<
    string,
    { text: string; blockerId?: string } & ({ result: Promise<void> } | { error: Error })
  >()
  function submit(key: string, text: string, blockerId?: string, accepted?: () => void) {
    const prior = receipts.get(key)
    if (prior) {
      if (prior.text !== text || prior.blockerId !== blockerId)
        throw Error('Steering request already used for another message.')
      if ('error' in prior) throw prior.error
      return prior.result
    }
    if (state.phase === 'closed') throw Error('This turn has ended.')
    if (state.phase !== 'ready')
      throw Error('Waiting for confirmation of the previous instruction.')
    if (blockerId !== undefined && (blocker.phase !== 'waiting' || blocker.id !== blockerId))
      throw Error('This blocker is no longer waiting for an answer. Check the latest Team update.')
    if (receipts.size >= 100) throw Error('Steering limit reached for this turn.')
    const result = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (state.phase !== 'sending' || state.key !== key) return
        state.phase = 'uncertain'
        reject(
          new UnconfirmedSteer('Delivery unconfirmed. Check the transcript before sending again.'),
        )
      }, timeoutMs)
      state = { phase: 'sending', timer, resolve, reject, key, text, blockerId, accepted }
    })
    receipts.set(key, { text, result, blockerId })
    // The turn already owns the note. Never echo untrusted model text into an operator instruction.
    const instruction = blockerId ? 'Answer to your latest Team blocker:\n' + text : text
    send({
      id: 'steer:' + key,
      method: 'turn/steer',
      params: { threadId, expectedTurnId, input: [{ type: 'text', text: instruction }] },
    })
    return result
  }
  function reply(id: string, turnId: unknown, error: unknown) {
    if ((state.phase !== 'sending' && state.phase !== 'uncertain') || id !== 'steer:' + state.key)
      return
    const pending = state
    clearTimeout(pending.timer)
    state = { phase: 'ready' }
    if (error) {
      const rejection = Error('Codex rejected this instruction. Your draft was kept.')
      // If HTTP already timed out, a subsequent lookup must see the rejection.
      if (pending.phase === 'uncertain')
        receipts.set(pending.key, {
          text: pending.text,
          blockerId: pending.blockerId,
          error: rejection,
        })
      pending.reject(rejection)
      return
    }
    if (
      turnId !== expectedTurnId ||
      !record({
        type: 'turn.steered',
        requestId: pending.key,
        text: pending.text,
        ...(pending.blockerId ? { blockerId: pending.blockerId } : {}),
      })
    ) {
      state = { phase: 'closed' }
      pending.reject(Error('Could not verify the accepted turn. Check the transcript.'))
      return
    }
    if (pending.phase === 'uncertain')
      receipts.set(pending.key, {
        text: pending.text,
        blockerId: pending.blockerId,
        result: Promise.resolve(),
      })
    if (blocker.phase === 'waiting' && blocker.id === pending.blockerId)
      blocker = { phase: 'clear' }
    // Only the first verified journal write may trigger side effects, including
    // when the HTTP request timed out and a late Codex receipt arrived.
    pending.resolve()
    try {
      pending.accepted?.()
    } catch {
      /* Steering is already journaled. */
    }
  }
  function close() {
    if (state.phase === 'sending' || state.phase === 'uncertain') {
      clearTimeout(state.timer)
      state.reject(Error('Turn ended before delivery was confirmed. Check the transcript.'))
    }
    state = { phase: 'closed' }
  }
  function canVerify() {
    return state.phase === 'ready' && blocker.phase === 'clear' && receipts.size === 0
  }
  return { submit, reply, close, observeNote, canVerify }
}
