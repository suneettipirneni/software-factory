// Each Factory job owns one turn. Keep receipts for its lifetime so an HTTP
// retry cannot silently deliver the same instruction twice.
export class UnconfirmedSteer extends Error {}

type Pending = {
  phase: 'sending' | 'uncertain'
  key: string
  text: string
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
  const receipts = new Map<
    string,
    { text: string } & ({ result: Promise<void> } | { error: Error })
  >()
  function submit(key: string, text: string) {
    const prior = receipts.get(key)
    if (prior) {
      if (prior.text !== text) throw Error('Steering request already used for another message.')
      if ('error' in prior) throw prior.error
      return prior.result
    }
    if (state.phase === 'closed') throw Error('This turn has ended.')
    if (state.phase !== 'ready')
      throw Error('Waiting for confirmation of the previous instruction.')
    if (receipts.size >= 100) throw Error('Steering limit reached for this turn.')
    const result = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (state.phase !== 'sending' || state.key !== key) return
        state.phase = 'uncertain'
        reject(
          new UnconfirmedSteer('Delivery unconfirmed. Check the transcript before sending again.'),
        )
      }, timeoutMs)
      state = { phase: 'sending', timer, resolve, reject, key, text }
    })
    receipts.set(key, { text, result })
    send({
      id: 'steer:' + key,
      method: 'turn/steer',
      params: { threadId, expectedTurnId, input: [{ type: 'text', text }] },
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
        receipts.set(pending.key, { text: pending.text, error: rejection })
      pending.reject(rejection)
      return
    }
    if (
      turnId !== expectedTurnId ||
      !record({ type: 'turn.steered', requestId: pending.key, text: pending.text })
    ) {
      state = { phase: 'closed' }
      pending.reject(Error('Could not verify the accepted turn. Check the transcript.'))
      return
    }
    if (pending.phase === 'uncertain')
      receipts.set(pending.key, { text: pending.text, result: Promise.resolve() })
    pending.resolve()
  }
  function close() {
    if (state.phase === 'sending' || state.phase === 'uncertain') {
      clearTimeout(state.timer)
      state.reject(Error('Turn ended before delivery was confirmed. Check the transcript.'))
    }
    state = { phase: 'closed' }
  }
  return { submit, reply, close }
}
