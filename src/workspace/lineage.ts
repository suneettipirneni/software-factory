import type { Task } from '../tasks/types.ts'

export function relationships(tasks: Task[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const paths = new Map<string, Task[]>()
  const edges = new Map<number, Set<number>>()
  for (const t of tasks) {
    const parents = new Set(
      [...(t.requires || []), t.handoff?.previous, t.replaces, t.parent].filter(
        (id): id is number => id !== undefined && byId.has(id) && id !== t.id,
      ),
    )
    edges.set(t.id, parents)
    if (t.stage === 'Done') continue
    for (const path of new Set(t.entries.filter((e) => e.kind === 'diff').map((e) => e.text))) {
      const group = paths.get(path) || []
      group.push(t)
      paths.set(path, group)
    }
  }
  const overlaps = [...paths].filter(([, list]) => list.length > 1)
  const linked = new Set([...edges].flatMap(([id, set]) => (set.size ? [id, ...set] : [])))
  const pending = new Set(byId.keys())
  const lanes: Task[][] = []
  while (pending.size) {
    const next = [...pending].filter((id) => ![...edges.get(id)!].some((p) => pending.has(p)))
    if (!next.length) {
      lanes.push([...pending].map((id) => byId.get(id)!))
      break
    }
    lanes.push(next.map((id) => byId.get(id)!))
    for (const id of next) pending.delete(id)
  }
  return { edges, lanes, linked, overlaps, byId }
}
