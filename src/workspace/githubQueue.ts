import { failed, type WorkflowRun, type WorkItem } from '../../shared/github.ts'

export const views = [
  'All PRs',
  'Needs review',
  'Changes requested',
  'Approved',
  'Drafts',
  'Failed runs',
  'With sessions',
  'In Team',
] as const
export const sorts = [
  'Default',
  'Updated',
  'Oldest update',
  'Largest diff',
  'Smallest diff',
] as const
type Filters = { query: string; view: (typeof views)[number]; sort: (typeof sorts)[number] }
type Queue = Filters & ({ phase: 'following' } | { phase: 'selected'; number: number })
export const initialQueue: Queue = {
  phase: 'following',
  query: '',
  view: 'All PRs',
  sort: 'Default',
}
export type QueueEvent =
  | { type: 'reset' }
  | { type: 'filter'; filters: Partial<Filters> }
  | { type: 'select'; item: WorkItem; visible: WorkItem[] }

export function queueTransition(state: Queue, event: QueueEvent): Queue {
  switch (event.type) {
    case 'reset':
      return initialQueue
    case 'filter':
      return { ...state, ...event.filters }
    case 'select':
      return event.visible.includes(event.item)
        ? { ...state, phase: 'selected', number: event.item.number }
        : state
  }
}

export function headFailures(repo: string, item: WorkItem, runs: WorkflowRun[]) {
  const head = item.headRefOid
  if (!head || !/^[a-f0-9]{40}$/i.test(head)) return []
  return runs.filter((run) => run.repo === repo && run.head === head && failed(run.conclusion))
}

export type PullRow = { item: WorkItem; failures: WorkflowRun[]; sessions: number; team: boolean }
export function decision(item: WorkItem) {
  switch (item.reviewDecision) {
    case 'APPROVED':
      return 'Approved'
    case 'CHANGES_REQUESTED':
      return 'Changes requested'
    case 'REVIEW_REQUIRED':
      return 'Needs review'
    default:
      return 'No decision'
  }
}
function matches(row: PullRow, view: Filters['view']) {
  switch (view) {
    case 'All PRs':
      return true
    case 'Drafts':
      return !!row.item.isDraft
    case 'Failed runs':
      return row.failures.length > 0
    case 'With sessions':
      return row.sessions > 0
    case 'In Team':
      return row.team
    case 'Needs review':
      return !row.item.isDraft && decision(row.item) === view
    default:
      return decision(row.item) === view
  }
}
function rank(item: WorkItem, sort: Filters['sort']) {
  if (sort === 'Default') return 0
  if (sort === 'Updated' || sort === 'Oldest update') {
    const date = Date.parse(item.updatedAt)
    return Number.isFinite(date) ? (sort === 'Updated' ? -date : date) : Infinity
  }
  if (item.additions == null || item.deletions == null) return Infinity
  return (item.additions + item.deletions) * (sort === 'Largest diff' ? -1 : 1)
}
export function pullQueue(rows: PullRow[], state: Queue) {
  const terms = state.query.trim().toLowerCase().split(/\s+/)
  const visible = rows
    .filter((row) => {
      if (!matches(row, state.view)) return false
      const i = row.item
      const text = [
        i.number,
        i.title,
        i.author?.login,
        i.headRefName,
        i.baseRefName,
        i.headRefOid,
        ...i.labels.map((l) => l.name),
      ]
        .join(' ')
        .toLowerCase()
      return terms.every((term) =>
        /^#\d+$/.test(term)
          ? term === '#' + i.number
          : term.startsWith('@')
            ? i.author?.login?.toLowerCase() === term.slice(1)
            : text.includes(term),
      )
    })
    .sort((a, b) => rank(a.item, state.sort) - rank(b.item, state.sort))
  const selected =
    state.phase === 'selected' ? visible.find((row) => row.item.number === state.number) : undefined
  return { visible, current: selected ?? visible[0] }
}

type RunFilters = { query: string; failuresOnly: boolean }
type RunList = RunFilters & ({ phase: 'browsing' } | { phase: 'inspecting'; run: WorkflowRun })
export function matchingRuns(runs: WorkflowRun[], filters: RunFilters) {
  const terms = filters.query.trim().toLowerCase().split(/\s+/)
  return runs.filter((r) => {
    if (filters.failuresOnly && !failed(r.conclusion)) return false
    const text = [r.name, r.headBranch, r.status, r.conclusion, r.run, r.head]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => (/^#\d+$/.test(term) ? term === '#' + r.run : text.includes(term)))
  })
}
export function openRuns(runs: WorkflowRun[], requested?: WorkflowRun): RunList {
  const filters = { query: '', failuresOnly: false }
  const run = requested ?? runs[0]
  return run && runs.includes(run)
    ? { ...filters, phase: 'inspecting', run }
    : { ...filters, phase: 'browsing' }
}
// Filtering can close a job inspector but must never initiate another read.
export function runTransition(
  state: RunList,
  event: (
    { type: 'filter'; filters: Partial<RunFilters> } | { type: 'inspect'; run: WorkflowRun }
  ) & { runs: WorkflowRun[] },
): RunList {
  if (event.type === 'inspect')
    return matchingRuns(event.runs, state).includes(event.run)
      ? { ...state, phase: 'inspecting', run: event.run }
      : state
  const filters = { query: state.query, failuresOnly: state.failuresOnly, ...event.filters }
  if (state.phase === 'inspecting' && matchingRuns(event.runs, filters).includes(state.run))
    return { ...state, ...filters }
  return { ...filters, phase: 'browsing' }
}
