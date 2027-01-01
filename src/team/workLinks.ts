import { issueBlockers, type Board } from '../../shared/board.ts'
import type { Goal } from '../../shared/loops.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import { hasTeamSession } from '../tasks/teamSessions.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import type { Task } from '../tasks/types.ts'
import { ticketLabel } from '../production/desk.ts'
import { stages } from '../board/stages.ts'
import { codeSpans, linkSpans } from './messageSpans.ts'
import type { Selection } from './formatDraft.ts'

export type WorkLink = {
  kind: 'Issue' | 'Epic' | 'Sprint' | 'Goal' | 'Session'
  code: string
  label: string
  title: string
  status: string
  detail?: string
  link: string
  open: () => void
}
type Sources = {
  repo: string
  scope?: string
  board?: Board
  owners: Map<string, string>
  tasks: Task[]
  goals: Goal[]
  tickets?: Ticket[]
  openBoard: (id: string) => void
  openGoal: (id: string) => void
  openSession?: (ticket: string) => void
  show: (task: Task) => void
}

export function workLink(repo: string, code: string) {
  return 'factory://ref/' + encodeURIComponent(repo) + '/' + code
}

// Resolve from current project data. A title or status supplied in a message is never authoritative.
export function workIndex({
  repo,
  scope = repo,
  board,
  owners,
  tasks,
  goals,
  tickets,
  show,
  openGoal,
  openSession,
  openBoard,
}: Sources) {
  const items = new Map<string, WorkLink>()
  const ambiguous = new Set<string>()
  function add(item: Omit<WorkLink, 'link' | 'label'>) {
    const key = item.code.toUpperCase()
    if (items.has(key)) ambiguous.add(key)
    if (ambiguous.has(key)) {
      items.delete(key)
      return
    }
    items.set(key, { ...item, label: item.code, link: workLink(scope, item.code) })
  }
  if (board) {
    for (const issue of board.issues) {
      const { id, title, assignee, column } = issue
      add({
        kind: 'Issue',
        code: id,
        title,
        status:
          issue.blocked || issue.deliveryBlock || issueBlockers(board, issue).length
            ? 'Blocked'
            : stages[column],
        detail: [
          issue.priority[0].toUpperCase() + issue.priority.slice(1) + ' priority',
          assignee ? (owners.get(assignee) ?? assignee) : 'Unassigned',
        ].join(' · '),
        open: () => openBoard(id),
      })
    }
    for (const epic of board.epics) {
      const count = board.issues.filter((i) => i.epic === epic.id).length
      add({
        kind: 'Epic',
        code: epic.id,
        title: epic.title,
        status: count + (count === 1 ? ' issue' : ' issues'),
        open: () => openBoard(epic.id),
      })
    }
    for (const sprint of board.sprints)
      add({
        kind: 'Sprint',
        code: sprint.id,
        title: sprint.title,
        status: sprint.phase,
        detail: sprint.goal,
        open: () => openBoard(sprint.id),
      })
  }
  for (const goal of goals)
    if (goal.repo === repo)
      add({
        kind: 'Goal',
        code: 'GOAL-' + goal.id,
        title: goal.title,
        status: goal.status,
        open: () => openGoal(goal.id),
      })
  for (const ticket of tickets ?? []) {
    if (openSession && hasTeamSession(ticket) && ticket.boardIssue) {
      add({
        kind: 'Session',
        code: 'SF-T' + ticket.id,
        title: ticket.title,
        status: ticketLabel(ticket),
        detail: ticket.boardIssue,
        open: () => openSession(ticket.id),
      })
    }
    add({
      kind: 'Goal',
      code: 'GOAL-' + ticket.id,
      title: ticket.title,
      status: ticketLabel(ticket),
      open: () => openGoal(ticket.id),
    })
  }
  for (const task of tasks)
    if (task.repo === repo && !task.side && !task.handoff?.channel.startsWith('@')) {
      add({
        kind: 'Session',
        code: sessionCode(task.id),
        title: task.title,
        status: task.following ? 'Running' : (task.outcome ?? task.stage),
        detail: task.profile ?? task.agent,
        open: () => show(task),
      })
    }
  // Short goal and Team session codes are only safe when they identify a single goal.
  const short = new Map<string, WorkLink | null>()
  for (const item of items.values())
    if (item.kind === 'Goal' || item.code.startsWith('SF-T')) {
      const key = item.code.slice(0, item.kind === 'Goal' ? 13 : 12).toUpperCase()
      short.set(key, short.has(key) ? null : item)
    }
  for (const [key, item] of short)
    if (item && !items.has(key)) item.label = item.code.slice(0, key.length)
  return { scope, items, short }
}
export type WorkIndex = ReturnType<typeof workIndex>

function lookup(index: WorkIndex, code: string) {
  const key = code.toUpperCase()
  return index.items.get(key) ?? index.short.get(key)
}

export type Suggestion = Pick<WorkLink, 'kind' | 'title' | 'status' | 'code' | 'link'>

export function workSuggestions(index: WorkIndex, token: string) {
  const lower = token.toLowerCase()
  const named = lower.includes(':')
  // Enter on a completed code should post the message.
  if (!named && lookup(index, token)) return []
  const [kind, filter] = lower.split(':')
  const matches: Suggestion[] = []
  for (const item of index.items.values()) {
    const code = item.code.toLowerCase()
    if (named) {
      if (item.kind.toLowerCase() !== kind) continue
      if (!code.includes(filter) && !item.title.toLowerCase().includes(filter)) continue
    } else if (!code.startsWith(lower)) continue
    matches.push({
      kind: item.kind,
      title: item.title,
      status: item.status,
      code: item.label,
      link: item.link,
    })
    if (matches.length === 6) break
  }
  return matches
}

export function workSpans(index: WorkIndex, body: string, code = codeSpans(body)) {
  const protectedSpans = [...code, ...linkSpans(body)]
  const prefix = workLink(index.scope, '')
  const spans = []
  for (const match of body.matchAll(
    /\b(?:[a-z][a-z\d+.-]{0,31}:\/\/|www\.)[^\s<>\[\]]+|(?<![\p{L}\p{N}_/@#.\\-])(?:(?:ISS|EP|SP)-[1-9]\d*|SF-S?\d+|(?:GOAL-|SF-T)[a-z\d]+(?:-[a-z\d]+)*)(?![\p{L}\p{N}_/\\-]|\.[\p{L}\p{N}])/giu,
  )) {
    const start = match.index
    if (protectedSpans.some((span) => span.start <= start && span.end > start)) continue
    const token = match[0]
    const raw = token.startsWith(prefix) ? token.replace(/[.,!?;:)*~'"]+$/, '') : token
    const item = lookup(index, raw.startsWith(prefix) ? raw.slice(prefix.length) : raw)
    if (item) spans.push({ start, end: start + raw.length, item, label: item.label })
  }
  return spans
}

export function resolveLinks(
  index: WorkIndex,
  body: string,
  explicit: string[] = [],
  format: 'plain' | 'markdown' = 'plain',
) {
  const found = new Map<string, WorkLink>()
  for (const id of explicit) {
    const item = lookup(index, id)
    if (item) found.set(item.code, item)
  }
  let display = ''
  let cursor = 0
  for (const { start, end, item, label } of workSpans(index, body)) {
    found.set(item.code, item)
    display += body.slice(cursor, start)
    display += format === 'markdown' ? '[' + label + '](#factory-work-' + item.code + ')' : label
    cursor = end
  }
  return { display: display + body.slice(cursor), links: [...found.values()] }
}

export function insertLink(target: Selection, live: string, link: WorkLink, index: WorkIndex) {
  const current = index.items.get(link.code.toUpperCase())
  if (target.body !== live || current?.link !== link.link) return
  const before = live.slice(0, target.start)
  const after = live.slice(target.end)
  const code = current.label
  const prefix = before + (/\S$/.test(before) ? ' ' : '') + code + (/^\s/.test(after) ? '' : ' ')
  return { body: prefix + after, start: prefix.length, end: prefix.length }
}
