import type { LocalState } from '../../shared/contracts.ts'

type Key = keyof LocalState
export type Snapshot = { key: Key; value: LocalState[Key]; feedback?: 'inline' }
export type WriteStatus =
  { key: Key; phase: 'saving' } | { key: Key; phase: 'failed'; reason: string }
type State =
  | { phase: 'saved' }
  | { phase: 'saving'; snapshot: Snapshot }
  | { phase: 'failed'; snapshot: Snapshot; reason: string }

// Each key is a full snapshot. A newer edit supersedes a rejected or queued
// snapshot for that key, while unrelated collections keep saving in order.
export function writeQueue(
  send: (snapshot: Snapshot) => Promise<unknown>,
  warn: (message: string, snapshot: Snapshot) => void,
  onPending?: (pending: boolean) => void,
) {
  const states = new Map<Key, State>()
  let tail = Promise.resolve()
  let status: readonly WriteStatus[] = []
  const listeners = new Set<() => void>()
  function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function unsaved() {
    return [...states.values()].some((s) => s.phase !== 'saved')
  }
  // Notify synchronously, including the interval before the first send runs.
  // Failed and retrying snapshots both keep the document protected.
  function transition(key: Key, next: State) {
    states.set(key, next)
    onPending?.(unsaved())
    // Expose only collection names and errors, never the private snapshot bodies.
    const summary: WriteStatus[] = []
    for (const [key, state] of states) {
      if (state.phase === 'saved') continue
      summary.push(
        state.phase === 'failed'
          ? { key, phase: 'failed', reason: state.reason }
          : { key, phase: 'saving' },
      )
    }
    status = summary
    for (const listener of listeners) listener()
  }
  function enqueue(snapshot: Snapshot) {
    const { key } = snapshot
    const saving: State = { phase: 'saving', snapshot }
    transition(key, saving)
    tail = tail.then(async () => {
      if (states.get(key) !== saving) return
      try {
        await send(snapshot)
        if (states.get(key) === saving) transition(key, { phase: 'saved' })
      } catch (error) {
        if (states.get(key) !== saving) return
        const reason =
          'Could not save ' +
          key +
          '. ' +
          (error instanceof Error ? error.message : 'Local database unavailable.')
        transition(key, { phase: 'failed', snapshot, reason })
        if (snapshot.feedback !== 'inline') warn(reason, snapshot)
      }
    })
  }
  async function drain() {
    let pending
    do {
      pending = tail
      await pending
    } while (pending !== tail)
  }
  async function flush() {
    const retried = new Set<Snapshot>()
    // Inspect state in the same continuation that verifies the tail. Awaiting
    // drain() here would leave an extra microtask for a late edit to slip in.
    for (;;) {
      const observed = tail
      await observed
      if (observed !== tail) continue
      let failure: string | undefined
      for (const state of states.values()) {
        if (state.phase !== 'failed') continue
        if (retried.has(state.snapshot)) failure ??= state.reason
        else {
          retried.add(state.snapshot)
          enqueue(state.snapshot)
        }
      }
      if (observed !== tail) continue
      if (failure) throw Error(failure)
      return
    }
  }
  // Retry only the currently failed version. A later edit may supersede it
  // before send, and a stale button must never replay a previous snapshot.
  function retry(key: Key) {
    const state = states.get(key)
    if (state?.phase === 'failed') enqueue(state.snapshot)
  }
  function pending() {
    return [...states.values()].flatMap((s) => (s.phase === 'saved' ? [] : [s.snapshot]))
  }
  return {
    enqueue,
    subscribe,
    status: () => status,
    retry,
    flush,
    drain,
    pending,
    unsaved,
  }
}
