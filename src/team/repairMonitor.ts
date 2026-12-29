import type { RepairProgress } from '../../shared/repairProgress.ts'

type State =
  | { phase: 'closed' }
  | { phase: 'loading'; request: number }
  | { phase: 'refreshing'; request: number; data: RepairProgress }
  | { phase: 'settled'; data: RepairProgress }
  | { phase: 'failed' }
type Event =
  | { type: 'close' }
  | { type: 'read'; request: number }
  | { type: 'failed'; request: number }
  | { type: 'received'; request: number; data: RepairProgress }

export function monitorTransition(state: State, event: Event): State {
  if (event.type === 'close') return { phase: 'closed' }
  if (event.type === 'read') {
    if (state.phase === 'loading' || state.phase === 'refreshing') return state
    return state.phase === 'settled'
      ? { phase: 'refreshing', request: event.request, data: state.data }
      : { phase: 'loading', request: event.request }
  }
  if (!('request' in state) || event.request !== state.request) return state
  if (event.type === 'failed') return { phase: 'failed' }
  return { phase: 'settled', data: event.data }
}

// Poll only the visible, expanded receipt. An unsuccessful read clears old
// status immediately, including a previously displayed approval.
export function repairMonitor(
  load: (signal: AbortSignal) => Promise<RepairProgress>,
  render: (state: State) => void,
) {
  let state: State = { phase: 'closed' }
  let current: AbortController | undefined
  let serial = 0
  function send(event: Event) {
    const next = monitorTransition(state, event)
    if (state === next) return false
    state = next
    render(state)
    return true
  }
  async function read() {
    const request = ++serial
    if (!send({ type: 'read', request })) return
    current = new AbortController()
    try {
      const data = await load(current.signal)
      send({ type: 'received', request, data })
    } catch {
      send({ type: 'failed', request })
    }
  }
  function poll() {
    if (
      state.phase !== 'closed' &&
      !(state.phase === 'settled' && state.data.phase === 'discarded')
    )
      return read()
  }
  function close() {
    send({ type: 'close' })
    current?.abort()
  }
  return { read, poll, close }
}
export type MonitorState = State
