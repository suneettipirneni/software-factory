import { sessionCode } from './sessionCode.ts'
// Session IDs survive the transition from queued package to running delivery.
type Node = { id: number; requires?: number[] }
type Delivery = Node & {
  title: string
  repo: string
  report?: string
  stage: string
  decision?: string
  source: string
  following?: boolean
  outcome?: string
  evidence?: string
  acceptance?: { done: boolean; text?: string }[]
  comments?: { resolved: boolean; replyDraft?: unknown }[]
}

export function validateGraph(rows: Node[]) {
  const pending = new Map<number, number>()
  const successors = new Map<number, number[]>()
  for (const row of rows) {
    if (pending.has(row.id)) throw Error('Duplicate delivery ID.')
    const parents = row.requires || []
    if (new Set(parents).size !== parents.length) throw Error('Duplicate prerequisite.')
    pending.set(row.id, parents.length)
    for (const id of parents) {
      const list = successors.get(id) || []
      list.push(row.id)
      successors.set(id, list)
    }
  }
  for (const id of successors.keys())
    if (!pending.has(id)) throw Error('Include every prerequisite or remove its link.')
  const ready = rows.filter((row) => pending.get(row.id) === 0).map((row) => row.id)
  for (const id of ready) {
    for (const child of successors.get(id) || []) {
      const count = pending.get(child)! - 1
      pending.set(child, count)
      if (!count) ready.push(child)
    }
  }
  if (ready.length !== rows.length) throw Error('Circular dependency. Remove a link to continue.')
}

export function validateDeliveries(rows: Delivery[]) {
  const byId = new Map(rows.map((t) => [t.id, t]))
  validateGraph(rows)
  for (const row of rows) {
    for (const id of row.requires || []) {
      const parent = byId.get(id)!
      if (!row.report || parent.report !== row.report || parent.repo !== row.repo)
        throw Error('Prerequisites must belong to the same report and project.')
    }
  }
}

export function deliveryProblem(t: Delivery) {
  if (
    t.stage !== 'Done' ||
    t.source !== 'Codex' ||
    t.decision !== 'Approved' ||
    t.outcome !== 'completed' ||
    t.following
  )
    return 'This turn has no completed delivery.'
  if (
    t.comments?.some(
      (c) => !c.resolved || (typeof c.replyDraft === 'string' && c.replyDraft.trim()),
    )
  )
    return 'Resolve open comments and post or discard draft replies before approval.'
  if (!t.acceptance?.length || t.acceptance.some((c) => !c.done || !c.text?.trim()))
    return 'Verify all acceptance checks before approval.'
  if (!t.evidence?.trim()) return 'Include verification evidence before approval.'
}

export function approved(t: Delivery) {
  return !deliveryProblem(t)
}

// Reopening an ancestor puts descendants on hold, even after intermediate approvals.
export function blockers<T extends Delivery>(
  row: Delivery,
  rows: T[],
  verifyParent?: (task: T) => void,
) {
  const pending = [...(row.requires || [])]
  if (!pending.length) return []
  const byId = new Map(rows.map((t) => [t.id, t]))
  const seen = new Set<number>()
  const blocked: number[] = []
  for (const id of pending) {
    if (seen.has(id)) continue
    seen.add(id)
    const t = byId.get(id)
    if (!t || t.repo !== row.repo || t.report !== row.report || !approved(t)) blocked.push(id)
    else {
      verifyParent?.(t)
      pending.push(...(t.requires || []))
    }
  }
  return blocked
}

export function assertReady(rows: Delivery[], id: number) {
  const task = rows.find((t) => t.id === id)
  if (!task || task.stage !== 'Queued' || task.source !== 'Local')
    throw Error('This package is no longer queued.')
  const ids = blockers(task, rows)
  if (ids.length)
    throw Error('Waiting for approval of ' + ids.map((n) => sessionCode(n)).join(', ') + '.')
  return task
}
