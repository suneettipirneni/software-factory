import type { LocalState } from '../../shared/contracts.ts'

type Row = string | { id: string | number }
type Plan =
  | { phase: 'manual'; reason: string }
  | { phase: 'mergeable'; rows: Row[]; local: number; remote: number }

function index(rows: unknown[], strings: boolean) {
  const byId = new Map<string | number, Row>()
  for (const row of rows) {
    const id = strings ? row : (row as { id?: unknown } | null)?.id
    if ((typeof id !== 'string' && typeof id !== 'number') || byId.has(id)) return
    byId.set(id, row as Row)
  }
  return byId
}
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

// Only combine independent records. Concurrent edits to the same delivery,
// linked discussion or version history need a human decision.
export function planMerge(
  key: keyof LocalState,
  base: unknown = [],
  local: unknown,
  remote: unknown,
): Plan {
  if (
    !Array.isArray(base) ||
    !Array.isArray(local) ||
    !Array.isArray(remote) ||
    ['layout', 'preferences', 'sessionViews', 'teamRead'].includes(key)
  )
    return { phase: 'manual', reason: 'These settings must be reviewed together.' }
  const original = index(base, key === 'projects')
  const mine = index(local, key === 'projects')
  const theirs = index(remote, key === 'projects')
  if (!original || !mine || !theirs)
    return { phase: 'manual', reason: 'Some records have missing or repeated IDs.' }
  for (const id of original.keys())
    // Follows are immutable memberships. Removing a follow cannot orphan
    // related records and must survive unrelated edits in another window.
    if (key !== 'teamFollows' && (!mine.has(id) || !theirs.has(id)))
      return {
        phase: 'manual',
        reason: 'Records were removed. Review their links before restoring any changes.',
      }
  let a = 0,
    b = 0
  const combined = new Map(theirs)
  for (const id of new Set([...theirs.keys(), ...mine.keys()])) {
    const old = original.get(id),
      left = mine.get(id),
      right = theirs.get(id)
    if (same(left, right)) continue
    if (same(left, old)) b++
    else if (same(right, old)) {
      if (left === undefined) combined.delete(id)
      else combined.set(id, left)
      a++
    } else return { phase: 'manual', reason: 'The same record changed in both versions.' }
  }
  return { phase: 'mergeable', rows: [...combined.values()], local: a, remote: b }
}
