import {
  repairInboxPage,
  type RepairCursor,
  type RepairInboxPage,
  type RepairInboxRow,
} from '../../shared/repairInbox.ts'
import { followsReceipt } from '../../shared/repairReceipt.ts'

type Snapshot = RepairInboxPage & { pages: number }
export type FixListState = Snapshot & {
  phase: 'loading' | 'failed' | 'ready' | 'refreshing' | 'loadingMore'
}
export const initialList: FixListState = { phase: 'loading', rows: [], pages: 0 }
type Action = 'start' | 'refresh' | 'more' | 'poll'

function append(current: Snapshot, raw: unknown, project: string): Snapshot {
  const { rows, next } = repairInboxPage.parse(raw)
  const before = current.next
  const ids = new Set(current.rows.map((r) => r.receipt.id))
  for (const { receipt } of rows) {
    if (
      receipt.project !== project ||
      ids.has(receipt.id) ||
      (before &&
        (receipt.updated > before.updated ||
          (receipt.updated === before.updated && receipt.id >= before.id)))
    )
      throw Error('Unexpected project or receipt order.')
  }
  return { rows: [...current.rows, ...rows], next, pages: current.pages + 1 }
}

// Publish one complete refresh at a time. A failed page clears every old
// approval. Refresh starts at the newest receipt, including after a failure.
export function fixList(
  project: string,
  load: (before: RepairCursor | undefined, signal: AbortSignal) => Promise<unknown>,
  render: (state: FixListState) => void,
) {
  let state = initialList
  let current: AbortController | undefined
  let closed = false
  function set(next: FixListState) {
    state = next
    render(next)
  }
  async function read(action: Action) {
    if (closed || current) return
    const more = action === 'more'
    if (more && (state.phase !== 'ready' || !state.next)) return
    if (action === 'poll' && state.phase !== 'ready') return
    const controller = new AbortController()
    current = controller
    const pages = more ? state.pages + 1 : Math.max(1, state.pages)
    const previous = new Map(state.rows.map(({ receipt }) => [receipt.id, receipt]))
    let snapshot: Snapshot = more ? state : initialList
    set({ ...state, phase: more ? 'loadingMore' : state.pages ? 'refreshing' : 'loading' })
    try {
      do {
        const raw = await load(snapshot.next, controller.signal)
        if (controller.signal.aborted) return
        snapshot = append(snapshot, raw, project)
      } while (snapshot.next && snapshot.pages < pages)
      for (const { receipt } of snapshot.rows) {
        const prior = previous.get(receipt.id)
        if (prior && !followsReceipt(prior, receipt))
          throw Error('A repair receipt changed unexpectedly.')
      }
      set({ ...snapshot, phase: 'ready' })
    } catch {
      if (!controller.signal.aborted) set({ ...initialList, phase: 'failed' })
    } finally {
      current = undefined
    }
  }
  return {
    read,
    close() {
      closed = true
      current?.abort()
    },
  }
}

export type FixNavigation =
  { phase: 'idle' } | { phase: 'opening'; id: string } | { phase: 'failed'; error: string }
export function canOpen({ receipt, channel, progress }: RepairInboxRow) {
  return Boolean(
    channel &&
    receipt.phase === 'ready' &&
    progress &&
    progress.phase !== 'discarded' &&
    progress.phase !== 'unavailable',
  )
}
