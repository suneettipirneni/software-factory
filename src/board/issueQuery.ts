import { priorities, type Board, type Issue } from '../../shared/board.ts'

export const all = {
  query: '',
  assignee: '',
  epic: '',
  sprint: '',
  blocked: false,
  label: '',
  milestone: '',
  priority: '',
}
export type Filters = typeof all
export type Scope = 'all' | 'open' | 'closed'
export const sorts = {
  newest: 'Newest',
  updated: 'Recently updated',
  priority: 'Priority',
  due: 'Due date',
  comments: 'Most comments',
}
export type Sort = keyof typeof sorts

export function indexIssues(board: Board) {
  const open = new Set(board.issues.filter((i) => i.column !== 'done').map((i) => i.id))
  const children = new Map<string, Issue[]>()
  for (const issue of board.issues) {
    if (!issue.parent) continue
    const items = children.get(issue.parent) ?? []
    items.push(issue)
    children.set(issue.parent, items)
  }
  return new Map(
    board.issues.map((issue) => {
      const pending = issue.blockedBy?.filter((id) => open.has(id)) ?? []
      const sub = children.get(issue.id) ?? []
      return [
        issue.id,
        {
          pending,
          blocked:
            issue.column !== 'done' && !!(pending.length || issue.blocked || issue.deliveryBlock),
          total: sub.length,
          done: sub.filter((i) => i.column === 'done').length,
          comments: issue.history.filter((h) => h.comment).length,
        },
      ]
    }),
  )
}
export type IssueIndex = ReturnType<typeof indexIssues>
export type Summary = NonNullable<ReturnType<IssueIndex['get']>>

export function searchIssues(
  board: Board,
  index: IssueIndex,
  f: Filters,
  owners: Map<string, string>,
  sort: Sort,
) {
  const terms = Array.from(f.query.toLowerCase().matchAll(/(-?)(?:([a-z]+):)?(?:"([^"]+)"|(\S+))/g))
  const matches = board.issues.filter((i) => {
    const meta = index.get(i.id)!
    if (
      (f.assignee && i.assignee !== f.assignee) ||
      (f.epic && i.epic !== f.epic) ||
      (f.sprint && i.sprint !== f.sprint) ||
      (f.blocked && !meta.blocked) ||
      (f.label && !i.labels?.includes(f.label)) ||
      (f.milestone && i.milestone !== f.milestone) ||
      (f.priority && i.priority !== f.priority)
    )
      return false
    if (!terms.length) return true
    const labels = i.labels ?? []
    const fields: Record<string, (string | undefined)[]> = {
      assignee: [i.assignee, owners.get(i.assignee ?? '')],
      label: labels,
      milestone: [i.milestone],
      parent: [i.parent],
      type: [i.kind],
      priority: [i.priority],
      status: [i.column],
      resolution: [i.resolution],
      due: [i.due],
      is: [i.column === 'done' ? 'closed' : 'open', meta.blocked ? 'blocked' : undefined],
    }
    const text = [
      i.id,
      i.title,
      i.description,
      i.blocked,
      i.deliveryBlock,
      ...labels,
      i.milestone,
      ...i.history.filter((h) => h.comment).map((h) => h.text),
    ]
      .join(' ')
      .toLowerCase()
    return terms.every(([raw, minus, key, quoted, plain]) => {
      const value = quoted ?? plain
      const hit =
        key === 'no'
          ? Object.hasOwn(fields, value) && !fields[value].some(Boolean)
          : Object.hasOwn(fields, key)
            ? fields[key].some((v) => v?.toLowerCase() === value)
            : text.includes(key ? raw.slice(minus.length) : value)
      return minus ? !hit : hit
    })
  })
  return matches.sort((a, b) => {
    if (sort === 'priority') return priorities.indexOf(b.priority) - priorities.indexOf(a.priority)
    if (sort === 'due') return (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31')
    if (sort === 'comments') return index.get(b.id)!.comments - index.get(a.id)!.comments
    if (sort === 'updated') return (b.history.at(-1)?.at ?? 0) - (a.history.at(-1)?.at ?? 0)
    return Number(b.id.slice(4)) - Number(a.id.slice(4))
  })
}
