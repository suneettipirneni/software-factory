import {
  applyBoard,
  issueBlockers,
  issueSnapshot,
  sameBrief,
  type Board,
  type Issue,
} from './board.ts'
import type { RecordItem, TeamPost } from './contracts.ts'
import { staffProject, type Staffing } from './production/staffing.ts'
import type { Learning } from './production/learning.ts'

export type IssueTriage = {
  phase: 'proposed' | 'blocked' | 'unassigned' | 'unmanaged' | 'tracking'
  manager?: string
  author: string
  body: string
  post: string
  created: number
  snapshot: ReturnType<typeof issueSnapshot>
}

export function triageBrief(issue: Issue) {
  return [issue.title, issue.description, ...(issue.labels ?? [])].join(' ')
}

// Board creation and the manager's routing decision are saved as one revision.
// The same policy that staffs a confirmed brief also works offline here.
export function triageCreated(
  board: Board,
  agents: RecordItem[],
  staffing: Staffing | undefined,
  experience: Learning | undefined,
  post: string,
  created: number,
): Board {
  const issue = board.issues.at(-1)
  if (!issue || issue.triage || issue.ticket || issue.column === 'done') return board
  const team = staffProject(
    agents,
    triageBrief(issue),
    experience?.stack ?? [],
    staffing,
    experience?.skills,
    issue.assignee,
  )
  const manager = team.delivery ?? team.lead ?? team.quality
  const assigned = agents.find((a) => a.id === issue.assignee)
  const owner = assigned ?? (manager ? team.builders[0] : undefined)
  const actor = manager
    ? { actor: manager.name, actorId: manager.id, role: manager.role }
    : 'Factory'
  const next =
    owner && !assigned
      ? applyBoard(
          board,
          { type: 'update', id: issue.id, changes: { assignee: owner.id } },
          agents,
          created,
          actor,
        )
      : board
  const updated = next.issues.at(-1)!
  const dependencies = issueBlockers(board, issue)
  const waiting = issue.blocked || dependencies.length
  let phase: IssueTriage['phase']
  let body: string
  if (!manager) {
    phase = 'unmanaged'
    body = issue.id + ' needs a manager. Add one in Project team to coordinate the work.'
  } else if (!owner || !team.builders.length) {
    phase = 'unassigned'
    body = 'I need an engineer for ' + issue.id + '. Can you bring one onto this project?'
  } else {
    const ownership = owner.name + ' owns ' + issue.id + '.'
    if (waiting) {
      phase = 'blocked'
      body =
        ownership +
        (dependencies.length
          ? ' We’re waiting on ' + dependencies.map((d) => d.id).join(', ') + '.'
          : ' There’s a blocker on the issue. Let’s clear it before we start.')
    } else if (issue.column === 'doing' || issue.column === 'review') {
      phase = 'tracking'
      body = ownership + ' I’ll leave the current work in place.'
    } else {
      phase = 'proposed'
      const tester = team.reviewers.find((a) => a.role === 'Tester' && a.id !== owner.id)
      body =
        ownership +
        (tester ? ' ' + tester.name + ' can check the result.' : '') +
        ' Should we start?'
    }
  }
  const triage = {
    phase,
    author: manager?.name ?? 'Factory',
    manager: manager?.id,
    post,
    created,
    body,
    snapshot: issueSnapshot(updated),
  }
  const history = [
    ...updated.history,
    { at: created, ...(typeof actor === 'string' ? { actor } : actor), text: 'Triaged · ' + body },
  ]
  return {
    ...next,
    revision: board.revision,
    issues: [...next.issues.slice(0, -1), { ...updated, triage, history }],
  }
}

export function triageMessage(project: string, issue: Issue): TeamPost | undefined {
  const t = issue.triage
  if (!t) return
  return {
    id: t.post,
    author: t.author,
    repo: project,
    channel: 'general',
    body: t.body,
    created: t.created,
    triageIssue: issue.id,
    boardLinks: [issue.id],
  }
}

export function mergeTriage(posts: TeamPost[], project: string, issues: Issue[]) {
  const seen = new Set(posts.filter((p) => p.repo === project).map((p) => p.id))
  const additions: TeamPost[] = []
  for (const issue of issues) {
    const message = triageMessage(project, issue)
    if (!message || seen.has(message.id)) continue
    seen.add(message.id)
    additions.push(message)
  }
  if (!additions.length) return posts
  const next = posts.slice()
  for (const message of additions) {
    const index = next.findLastIndex((p) => p.created <= message.created)
    next.splice(index + 1, 0, message)
  }
  return next
}

export function verifiedTriage(board: Board | undefined, post: TeamPost) {
  if (!post.triageIssue || post.channel !== 'general' || post.parent) return
  const issue = board?.issues.find((item) => item.id === post.triageIssue)
  const t = issue?.triage
  if (
    t &&
    post.id === t.post &&
    post.author === t.author &&
    post.created === t.created &&
    post.body === t.body
  )
    return issue
}

export function triageProposal(board: Board | undefined, post: TeamPost) {
  if (!board) return
  const issue = verifiedTriage(board, post)
  const t = issue?.triage
  if (
    !issue ||
    t?.phase !== 'proposed' ||
    issue.ticket ||
    (issue.column !== 'backlog' && issue.column !== 'ready') ||
    issue.blocked ||
    issueBlockers(board, issue).length ||
    !sameBrief(issue, t.snapshot) ||
    issue.assignee !== t.snapshot.assignee
  )
    return
  return { issue, action: 'Resolve ' + issue.id + ' — ' + issue.title }
}
