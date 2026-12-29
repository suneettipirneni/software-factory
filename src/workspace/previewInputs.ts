import type { BrowserRequest, Operation, Preview } from '../../shared/browser.ts'

// Send one frame per input burst. A click or special key ends the burst,
// keeping the pending text and the action it precedes in a single request.
export function previewInputs(dispatch: (operations: Operation[]) => void) {
  type Burst = { operations: Operation[]; timer: ReturnType<typeof setTimeout> }
  let collecting: Burst | undefined
  function cancel() {
    if (!collecting) return
    clearTimeout(collecting.timer)
    collecting = undefined
  }
  function flush() {
    if (!collecting) return
    const { operations } = collecting
    cancel()
    if (operations.length) dispatch(operations)
  }

  function push(op: Operation) {
    if (op.action === 'type' && !op.text) return
    if (!collecting) {
      const timer = setTimeout(() => {
        if (collecting?.timer === timer) flush()
      }, 70)
      collecting = { operations: [], timer }
    }
    const pending = collecting.operations
    const previous = pending.at(-1)
    if (op.action === 'type') {
      const joined = (previous?.text ?? '') + (op.text ?? '')
      if (previous?.action === 'type' && joined.length <= 2000) previous.text = joined
      else pending.push(op)
    } else if (op.action === 'scroll') {
      if (previous?.action === 'scroll') {
        const delta = Number(previous.text) + Number(op.text)
        previous.text = String(delta)
        if (!delta) pending.pop()
      } else pending.push(op)
    } else {
      pending.push(op)
      flush()
      return
    }
    if (pending.length >= 16) flush()
    else if (!pending.length) cancel()
  }
  return { push, flush, cancel }
}

type Action = BrowserRequest['action'] | 'handoff'
export type PreviewWorkflow =
  | { phase: 'idle' }
  | { phase: 'pending'; action: Action }
  | { phase: 'failed'; action: Action; error: string; refreshFailure?: string }

export function blockingAction(state: PreviewWorkflow) {
  if (state.phase !== 'pending' || state.action === 'status' || state.action === 'input') return
  return state.action
}

// A burst can queue behind another burst or a poll. Navigation and handoff
// are barriers. Only a stop can preempt one, and failure drops the remaining
// commands until an explicit retry or the next background refresh.
export function previewQueue(
  request: (command: BrowserRequest) => Promise<Preview | null>,
  changed: (state: PreviewWorkflow) => void,
  display: (page: Preview | null) => void,
) {
  let state: PreviewWorkflow = { phase: 'idle' }
  let generation = 0
  let tail: Promise<Preview | null> = Promise.resolve(null)
  function transition(next: PreviewWorkflow) {
    state = next
    changed(next)
  }
  function cancel() {
    generation++
    tail = Promise.resolve(null)
    state = { phase: 'idle' }
  }
  function send(command: BrowserRequest | { action: 'handoff'; id: string; controlId: string }) {
    const { action } = command
    const blocking = blockingAction(state)
    if (action === 'status' && state.phase === 'pending') return
    if (action === 'close' || action === 'revoke') {
      if (blocking === 'close' || blocking === action) return
      cancel()
    } else if (blocking) return

    // Neither poll outcome resolves an operator failure. A status-only
    // failure still clears on the next successful poll.
    const retainedFailure =
      action === 'status' && state.phase === 'failed' && state.action !== 'status'
        ? ({ phase: state.phase, action: state.action, error: state.error } as const)
        : undefined
    const version = generation
    transition({ phase: 'pending', action })
    const pending = tail.then(async () => {
      if (generation !== version) return null
      try {
        const page = await request(command.action === 'handoff' ? { action: 'status' } : command)
        if (generation !== version) return null
        display(page)
        if (
          command.action === 'handoff' &&
          (!page ||
            page.id !== command.id ||
            page.controlled ||
            page.controlId !== command.controlId)
        )
          throw Error('Preview control has changed. Check the current page before retrying.')
        if (tail === pending) transition(retainedFailure ?? { phase: 'idle' })
        return page
      } catch (error) {
        if (generation === version) {
          cancel()
          const message = error instanceof Error ? error.message : 'Preview unavailable.'
          transition(
            retainedFailure
              ? { ...retainedFailure, refreshFailure: message }
              : { phase: 'failed', action, error: message },
          )
        }
        return null
      }
    })
    tail = pending
    return pending
  }
  return { send, cancel }
}
