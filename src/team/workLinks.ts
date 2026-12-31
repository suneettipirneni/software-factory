import { issueBlockers, type Board } from '../../shared/board.ts'
import type { Goal } from '../../shared/loops.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import type { Task } from '../tasks/types.ts'
import { ticketLabel } from '../production/desk.ts'
import { stages } from '../board/stages.ts'
import { codeSpans } from './completions.ts'
import type { Selection } from './formatDraft.ts'

export type WorkLink = {
  kind: 'Issue' | 'Epic' | 'Sprint' | 'Goal' | 'Session'
  code: string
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
  openBoard,
}: Sources) {
  const items = new Map<string, WorkLink>()
  const ambiguous = new Set<string>()
  function add(item: Omit<WorkLink, 'link'>) {
    const key = item.code.toUpperCase()
    if (items.has(key)) ambiguous.add(key)
    if (ambiguous.has(key)) {
      items.delete(key)
      return
    }
    items.set(key, { ...item, link: workLink(scope, item.code) })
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
  for (const ticket of tickets ?? [])
    add({
      kind: 'Goal',
      code: 'GOAL-' + ticket.id,
      title: ticket.title,
      status: ticketLabel(ticket),
      open: () => openGoal(ticket.id),
    })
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
  // Short goal codes are only safe when they identify a single goal.
  const short = new Map<string, WorkLink | null>()
  for (const item of items.values())
    if (item.kind === 'Goal') {
      const key = item.code.slice(0, 13).toUpperCase()
      short.set(key, short.has(key) ? null : item)
    }
  return { scope, items, short }
}
export type WorkIndex = ReturnType<typeof workIndex>
export function resolveLinks(index: WorkIndex, body: string, explicit: string[] = []) {
  const found = new Map<string, WorkLink>()
  function add(token: string) {
    const key = token.toUpperCase()
    const item = index.items.get(key) ?? index.short.get(key)
    if (item) found.set(item.code, item)
    return item
  }
  for (const id of explicit) add(id)
  const code = codeSpans(body)
  const display = body.replace(
    /\b(?:[a-z][a-z\d+.-]{0,31}:\/\/|www\.)[^\s<>()\[\]]+|(?<![\p{L}\p{N}_/.-])(?:(?:ISS|EP|SP)-[1-9]\d*|SF-S?\d+|GOAL-[a-z\d]+(?:-[a-z\d]+)*)(?![\p{L}\p{N}_/-])/giu,
    (token, offset: number) => {
      if (code.some((s) => s.start <= offset && s.end > offset)) return token
      const prefix = workLink(index.scope, '')
      if (token.startsWith(prefix)) {
        const value = token.slice(prefix.length).replace(/[.,!?;:]+$/, '')
        const item = add(value)
        if (item) return shortCode(item) + token.slice(prefix.length + value.length)
      } else if (!token.includes('/') && !token.startsWith('www.')) add(token)
      return token
    },
  )
  return { display, links: [...found.values()] }
}

export function shortCode(item: WorkLink) {
  return item.kind === 'Goal' ? item.code.slice(0, 13) : item.code
}
export function insertLink(target: Selection, live: string, link: WorkLink, index: WorkIndex) {
  if (target.body !== live || index.items.get(link.code.toUpperCase())?.link !== link.link) return
  const before = live.slice(0, target.start)
  const after = live.slice(target.end)
  const code =
    link.kind === 'Goal' && !index.short.get(shortCode(link).toUpperCase())
      ? link.code
      : shortCode(link)
  const prefix = before + (/\S$/.test(before) ? ' ' : '') + code + (/^\s/.test(after) ? '' : ' ')
  return { body: prefix + after, start: prefix.length, end: prefix.length }
}
