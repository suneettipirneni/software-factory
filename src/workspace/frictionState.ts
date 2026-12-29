import { assignedAgent, resolveAgent } from '../../shared/pipelines.ts'
import { visibleTo } from '../../shared/libraryScope.ts'
import type { Issue, RecordItem } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'

export const priorities = ['Urgent', 'Normal', 'Low'] as const
export function availableOwners(records: RecordItem[], project: string) {
  const agents = records.filter((r) => r.kind === 'Agents' && visibleTo(r, project))
  const names = new Set<string>()
  const ambiguous = new Set<string>()
  for (const agent of agents) {
    if (names.has(agent.name)) ambiguous.add(agent.name)
    names.add(agent.name)
  }
  // Issues currently record names. Never guess between identically named profiles.
  return agents.filter((agent) => !ambiguous.has(agent.name))
}

export function linkedTask(tasks: Task[], project: string, id?: number) {
  if (id === undefined) return
  // Session navigation and updates are keyed by number alone.
  const matches = tasks.filter((t) => t.id === id)
  if (matches.length === 1 && matches[0].repo === project) return matches[0]
}

type FollowUp =
  { phase: 'unassigned' | 'unavailable' } | { phase: 'queued' | 'active' | 'finished'; task: Task }

export function followUp(issue: Issue, tasks: Task[]): FollowUp {
  if (issue.fix === undefined) return { phase: 'unassigned' }
  const task = linkedTask(tasks, issue.repo, issue.fix)
  if (
    !task ||
    task.id === issue.source ||
    (task.parent !== undefined && task.parent !== issue.source)
  )
    return { phase: 'unavailable' }
  if (task.stage === 'Done' && !task.following) return { phase: 'finished', task }
  if (task.stage === 'Queued' && task.source === 'Local' && !task.following)
    return { phase: 'queued', task }
  return { phase: 'active', task }
}

export function ownerFor(issue: Issue, link: FollowUp, agents: RecordItem[]) {
  if (link.phase === 'queued' || link.phase === 'active') return assignedAgent(agents, link.task)
  return issue.owner ? agents.find((a) => a.name === issue.owner) : resolveAgent(agents, 'Builder')
}

export function canQueue(issue: Issue, link: FollowUp) {
  return !issue.done && link.phase !== 'queued' && link.phase !== 'active'
}
type Change =
  | { type: 'resolve' | 'reopen' }
  | { type: 'assign'; owner: string }
  | { type: 'priority'; priority: NonNullable<Issue['priority']> }
  | { type: 'notes'; resolution: string }
  | { type: 'queued'; fix: Task }

export function transition(issue: Issue, link: FollowUp, event: Change): Issue {
  switch (event.type) {
    case 'resolve':
      return issue.done ? issue : { ...issue, done: true }
    case 'reopen':
      return issue.done ? { ...issue, done: false } : issue
    case 'assign':
      return link.phase === 'active' || issue.done ? issue : { ...issue, owner: event.owner }
    case 'priority':
      return issue.done ? issue : { ...issue, priority: event.priority }
    case 'notes':
      return { ...issue, resolution: event.resolution.trim() || undefined }
    case 'queued': {
      const { fix } = event
      if (
        !canQueue(issue, link) ||
        fix.repo !== issue.repo ||
        fix.stage !== 'Queued' ||
        fix.source !== 'Local' ||
        fix.following ||
        (fix.parent !== undefined && fix.parent !== issue.source) ||
        fix.id === issue.source
      )
        return issue
      return { ...issue, fix: fix.id, owner: fix.profile }
    }
  }
}

export function captureLesson(issue: Issue, save: (entry: RecordItem) => boolean) {
  const accepted = save({
    kind: 'Knowledge',
    id: issue.id,
    name: 'Lesson · ' + issue.body.split('\n')[0].slice(0, 39),
    body: [issue.body, issue.resolution].filter(Boolean).join('\n\n'),
    repo: issue.repo,
  })
  return accepted ? 'accepted' : 'rejected'
}
