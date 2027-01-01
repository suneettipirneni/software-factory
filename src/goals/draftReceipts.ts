// Revisions are opaque UUIDs. A successful compare-and-swap retires the
// previous revision even when its own receipt arrives out of order.
export type DraftChange = { id: string; previous?: string; revision?: string }

export function draftReceipts() {
  const retired = new Set<string>()
  const removed = new Set<string>()
  function current(id: string, revision: string) {
    return !removed.has(id) && !retired.has(revision)
  }
  function observe({ id, previous, revision }: DraftChange) {
    if (previous && previous !== revision) retired.add(previous)
    if (removed.has(id)) return false
    if (!revision) removed.add(id)
    return !revision || current(id, revision)
  }
  return { current, observe }
}
