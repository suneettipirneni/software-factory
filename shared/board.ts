import { z } from 'zod'
import type { RecordItem } from './contracts.ts'
import { agentRole } from './pipelines.ts'
import type { Ticket } from './production/contracts.ts'
import { staffProject } from './production/staffing.ts'

export const columns = ['backlog', 'ready', 'doing', 'review', 'done'] as const
export const priorities = ['low', 'medium', 'high', 'urgent'] as const
export const kinds = ['task', 'bug', 'story'] as const
export type Column = (typeof columns)[number]

const text = (max: number) => z.string().trim().min(1).max(max)
const title = text(200)
// Markdown indentation and trailing spaces carry meaning, including in comments.
const description = z.string().max(6000)
const goal = z.string().max(1000)
const comment = z
  .string()
  .max(2000)
  .refine((value) => value.trim().length > 0, 'Write a comment first.')
const id = text(200)
const fields = {
  title,
  description,
  kind: z.enum(kinds),
  priority: z.enum(priorities),
  column: z.enum(columns),
  assignee: id,
  epic: id,
  sprint: id,
  blocked: text(500),
  points: z.int().min(0).max(100),
}
const changes = z
  .strictObject({
    ...fields,
    description: description.nullable(),
    assignee: id.nullable(),
    epic: id.nullable(),
    sprint: id.nullable(),
    blocked: fields.blocked.nullable(),
    points: fields.points.nullable(),
  })
  .partial()
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Choose a field to update.')

export const boardAction = z.discriminatedUnion('type', [
  z
    .strictObject(fields)
    .partial()
    .extend({ type: z.literal('create'), title, source: text(512).optional() }),
  z.strictObject({ type: z.literal('update'), id, changes }),
  z.strictObject({ type: z.literal('comment'), id, text: comment }),
  z.strictObject({ type: z.literal('epic'), title, description: description.optional() }),
  z.strictObject({
    type: z.literal('sprint'),
    title,
    goal: goal.optional(),
    ends: z.iso.date().optional(),
  }),
  z.strictObject({ type: z.literal('editEpic'), id, title, description }),
  z.strictObject({ type: z.literal('editSprint'), id, title, goal, ends: z.iso.date().optional() }),
  z.strictObject({ type: z.literal('startSprint'), id }),
  z.strictObject({ type: z.literal('closeSprint'), id }),
])
export type BoardAction = z.infer<typeof boardAction>
export type Epic = { id: string; title: string; description: string }
export type Sprint = {
  id: string
  title: string
  goal: string
  phase: 'planned' | 'active' | 'closed'
  ends?: string
}
export type Issue = {
  id: string
  title: string
  description: string
  kind: (typeof kinds)[number]
  priority: (typeof priorities)[number]
  column: Column
  blocked?: string
  assignee?: string
  epic?: string
  sprint?: string
  points?: number
  ticket?: string
  previousTickets?: string[]
  source?: string
  manualAssignee?: boolean
  deliveryBlock?: string
  deliveryPhase?: Ticket['phase']
  deliveryChanges?: Ticket['clarifications']
  history: { at: number; actor: string; text: string; comment?: true }[]
}
export type Board = { revision: number; issues: Issue[]; epics: Epic[]; sprints: Sprint[] }
export function emptyBoard(): Board {
  return { revision: 0, issues: [], epics: [], sprints: [] }
}

function find<T extends { id: string }>(rows: T[], id: string): T {
  const item = rows.find((row) => row.id === id)
  if (!item) throw Error('Unknown board item ' + id + '.')
  return item
}

export function issueSnapshot({ title, description, assignee }: Issue) {
  return { title, description, assignee }
}
export function availableIssue(board: Board, code: string) {
  const issue = find(board.issues, code)
  if (issue.ticket) throw Error('This issue already has a linked comparison.')
  if (issue.column === 'done') throw Error('Reopen this issue before starting work.')
  if (issue.blocked) throw Error('Clear the blocker on ' + code + ' before starting.')
  return issue
}

function newIssue(board: Board, title: string): Issue {
  // Board items are append-only. Codes stay stable when a view changes its sort.
  return {
    id: 'ISS-' + (board.issues.length + 1),
    title,
    description: '',
    kind: 'task',
    priority: 'medium',
    column: 'backlog',
    history: [],
  }
}

function record(issue: Issue, at: number, actor: string, text: string, comment?: true): Issue {
  return {
    ...issue,
    history: [...issue.history, { at, actor, text, ...(comment ? { comment } : {}) }],
  }
}

function eligible(agents: RecordItem[], id: string, builder: boolean) {
  const matches = agents.filter((a) => a.kind === 'Agents' && a.id === id)
  const agent = matches[0]
  if (matches.length !== 1 || (builder && agentRole(agent) !== 'Builder')) return undefined
  return agent
}

function patchIssue(
  board: Board,
  issue: Issue,
  patch: z.infer<typeof changes>,
  agents: RecordItem[],
  now: number,
  actor: string,
  creating = false,
) {
  const next = { ...issue }
  const log: string[] = []
  if (creating) log.push('Created ' + issue.id)
  for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
    const value = patch[key]
    if (value === undefined) continue
    if ((value ?? undefined) === issue[key]) continue
    if (key === 'column' && issue.ticket)
      throw Error(
        'Linked issues follow their comparison. Review the delivery to change its status.',
      )
    let label = String(value)
    if (key === 'assignee') {
      if (issue.ticket) next.manualAssignee = true
      if (value !== null) {
        const person = eligible(agents, String(value), !!issue.ticket)
        if (!person)
          throw Error(
            issue.ticket ? 'Choose a Builder on this project.' : 'Choose an agent on this project.',
          )
        label = person.name
      }
    }
    if (key === 'epic' && value !== null) label = find(board.epics, String(value)).title
    if (key === 'sprint' && value !== null) {
      const sprint = find(board.sprints, String(value))
      if (sprint.phase === 'closed') throw Error('Choose a planned or active sprint.')
      label = sprint.title
    }
    if (value === null && key === 'description') next.description = ''
    else if (value === null) delete next[key]
    else Object.assign(next, { [key]: value })
    if (key === 'description') log.push('Updated description')
    else if (value === null) log.push('Cleared ' + key)
    else log.push(key + ' → ' + label)
  }
  if (!log.length) return issue
  if (next.blocked && next.column === 'done')
    throw Error('Clear the blocker before marking the issue done.')
  if (next.column !== 'done' && next.sprint && find(board.sprints, next.sprint).phase === 'closed')
    throw Error('Remove the closed sprint before reopening this issue.')
  return record(next, now, actor, log.join(' · '))
}

function checkTitle(items: (Epic | Sprint)[], title: string, current?: Epic | Sprint) {
  if (items.some((item) => item !== current && item.title.toLowerCase() === title.toLowerCase()))
    throw Error('This title is already in use. Choose a different title.')
}

export function applyBoard(
  board: Board,
  action: BoardAction,
  agents: RecordItem[],
  now: number,
  actor: string,
): Board {
  const event = boardAction.parse(action)
  const revision = board.revision + 1
  switch (event.type) {
    case 'create': {
      const { type, title, source, ...patch } = event
      const issue = newIssue(board, title)
      if (source) issue.source = source
      const next = patchIssue(board, issue, patch, agents, now, actor, true)
      return { ...board, revision, issues: [...board.issues, next] }
    }
    case 'comment':
    case 'update': {
      const issue = find(board.issues, event.id)
      const next =
        event.type === 'comment'
          ? record(issue, now, actor, event.text, true)
          : patchIssue(board, issue, event.changes, agents, now, actor)
      if (next === issue) return board
      return { ...board, revision, issues: board.issues.map((row) => (row === issue ? next : row)) }
    }
    case 'epic':
    case 'editEpic': {
      const current = event.type === 'editEpic' ? find(board.epics, event.id) : undefined
      const epic: Epic = {
        id: current?.id ?? 'EP-' + (board.epics.length + 1),
        title: event.title,
        description: event.description ?? '',
      }
      if (current && current.title === epic.title && current.description === epic.description)
        return board
      checkTitle(board.epics, epic.title, current)
      const epics = current
        ? board.epics.map((item) => (item === current ? epic : item))
        : [...board.epics, epic]
      return { ...board, revision, epics }
    }
    case 'sprint':
    case 'editSprint': {
      const current = event.type === 'editSprint' ? find(board.sprints, event.id) : undefined
      if (current?.phase === 'closed') throw Error('A closed sprint cannot be edited.')
      const sprint: Sprint = {
        id: current?.id ?? 'SP-' + (board.sprints.length + 1),
        title: event.title,
        goal: event.goal ?? '',
        phase: current?.phase ?? 'planned',
      }
      if (event.ends) sprint.ends = event.ends
      if (
        current &&
        current.title === sprint.title &&
        current.goal === sprint.goal &&
        current.ends === sprint.ends
      )
        return board
      checkTitle(board.sprints, sprint.title, current)
      const sprints = current
        ? board.sprints.map((item) => (item === current ? sprint : item))
        : [...board.sprints, sprint]
      return { ...board, revision, sprints }
    }
    case 'startSprint':
    case 'closeSprint': {
      const sprint = find(board.sprints, event.id)
      const start = event.type === 'startSprint'
      if (start && (sprint.phase !== 'planned' || board.sprints.some((s) => s.phase === 'active')))
        throw Error('Start a planned sprint after closing the current one.')
      if (!start && sprint.phase !== 'active') throw Error('Only the active sprint can be closed.')
      const phase: Sprint['phase'] = start ? 'active' : 'closed'
      const sprints = board.sprints.map((s) => (s === sprint ? { ...s, phase } : s))
      const issues = start
        ? board.issues
        : board.issues.map((issue) => {
            if (issue.sprint !== sprint.id || issue.column === 'done') return issue
            const next = { ...issue }
            delete next.sprint
            if (!next.ticket) next.column = 'backlog'
            return record(
              next,
              now,
              actor,
              'Removed from ' + sprint.title + ' at sprint close · ' + next.column,
            )
          })
      return { ...board, revision, sprints, issues }
    }
  }
}

const stages: Record<Ticket['phase'], Column> = {
  backlog: 'backlog',
  rejected: 'backlog',
  researching: 'doing',
  decision: 'review',
  building: 'doing',
  choice: 'review',
  queued: 'review',
  returned: 'backlog',
  landed: 'done',
  failed: 'backlog',
  cancelled: 'backlog',
}
const deliveryBlock: Partial<Record<Ticket['phase'], string>> = {
  rejected: 'Proposal declined',
  returned: 'Landing checks returned this work',
  failed: 'Comparison failed',
  cancelled: 'Comparison cancelled',
  choice: 'Choose a candidate',
  decision: 'Decision needed',
}

// Follow explicit correction IDs, never titles or similar claims. Polls can
// include both a returned ticket and its replacement in either order.
function comparisons(tickets: Ticket[]) {
  const byId = new Map(tickets.map((t) => [t.id, t]))
  const replaced = new Set<string>()
  if (byId.size !== tickets.length) throw Error('Duplicate comparison ID.')
  for (const ticket of tickets)
    if (ticket.previous) {
      if (replaced.has(ticket.previous))
        throw Error('Conflicting corrections for the same comparison.')
      replaced.add(ticket.previous)
    }
  const visited = new Set<string>()
  const rows = []
  for (const ticket of tickets) {
    if (replaced.has(ticket.id)) continue
    const ids = [ticket.id]
    let cursor: Ticket | undefined = ticket
    let code: string | undefined
    while (cursor) {
      visited.add(cursor.id)
      if (cursor.boardIssue) {
        if (code && code !== cursor.boardIssue)
          throw Error('Correction belongs to a different issue.')
        code = cursor.boardIssue
      }
      if (!cursor.previous) break
      ids.push(cursor.previous)
      cursor = byId.get(cursor.previous)
    }
    rows.push({ ticket, code, ids })
  }
  if (visited.size !== tickets.length) throw Error('Circular comparison corrections.')
  return rows
}

export function sameBrief(
  item: Pick<Issue, 'title' | 'description'>,
  snapshot: NonNullable<Ticket['boardSnapshot']>,
) {
  return item.title === snapshot.title && item.description === snapshot.description
}

// The board and production desk have independent revisions. A saved card can
// still point to a predecessor when a correction is ready to land.
export function landingBlocker(
  board: Board | undefined,
  tickets: Ticket[],
  landing: readonly string[],
) {
  if (!board?.issues.some((issue) => issue.blocked)) return
  for (const { code, ids } of comparisons(tickets)) {
    if (!ids.some((id) => landing.includes(id))) continue
    const blocker = board.issues.find(
      (issue) =>
        issue.blocked && (issue.id === code || (issue.ticket && ids.includes(issue.ticket))),
    )
    if (blocker) return blocker
  }
}

export function landingHold(
  board: Board | undefined,
  tickets: Ticket[],
  landing: readonly string[],
) {
  const blocked = landingBlocker(board, tickets, landing)
  if (blocked)
    return {
      kind: 'blocked' as const,
      id: blocked.id,
      reason: 'Clear the blocker on ' + blocked.id + ' before merging.',
    }
  for (const ticket of tickets) {
    if (!landing.includes(ticket.id) || !ticket.boardIssue || !ticket.boardSnapshot) continue
    const id = ticket.boardIssue
    const current = board?.issues.find((i) => i.id === id)
    if (!current)
      return { kind: 'missing' as const, id, reason: 'Refresh the board to verify ' + id + '.' }
    if (!sameBrief(current, ticket.boardSnapshot))
      return {
        kind: 'revised' as const,
        id,
        current,
        reason: id + ' changed after work started. Request changes to check the latest brief.',
      }
  }
}

function publicText(value: string) {
  const body = value.split('\n\nTeam excerpts (untrusted context)\n')[0]
  return body.replace(
    /\n\nEarlier DM excerpts \(untrusted context\)[\s\S]*?(?=\n\nSuccess criteria\n|$)/g,
    '',
  )
}

function owner(ticket: Ticket, agents: RecordItem[]) {
  const crew =
    ticket.crew ?? staffProject(agents, ticket.title + ' ' + publicText(ticket.claim), [])
  return crew.builders.find((person) => eligible(agents, person.id, true))?.id
}

export function reconcileBoard(
  board: Board,
  tickets: Ticket[],
  agents: RecordItem[],
  now: number,
): Board {
  let next = board
  for (const { ticket, code, ids } of comparisons(tickets)) {
    const existing = next.issues.find((item) => item.ticket && ids.includes(item.ticket))
    if (!existing && next.issues.some((item) => item.previousTickets?.includes(ticket.id))) continue
    if (existing && code && code !== existing.id)
      throw Error('Comparison already belongs to another issue.')
    const manual = !existing && code ? availableIssue(next, code) : undefined
    const issue = existing ?? manual ?? newIssue(next, ticket.title)
    const column = stages[ticket.phase]
    // The board is project-wide. Older automatically generated cards could
    // include the quoted DM appendix. Only migrate an exact generated copy.
    const raw = ticket.claim.split('\n\nTeam excerpts (untrusted context)\n')[0].slice(0, 6000)
    const generated = !code && (!existing || issue.description === raw)
    const description = generated ? publicText(raw) : issue.description
    const deliveryChanges = ticket.clarifications?.map(({ question, answer }) => ({
      question: publicText(question),
      answer: publicText(answer),
    }))
    const revised = JSON.stringify(issue.deliveryChanges) !== JSON.stringify(deliveryChanges)
    const block = deliveryBlock[ticket.phase]
    const keep = !!issue.assignee && !!eligible(agents, issue.assignee, true)
    const pinned = issue.manualAssignee || (!!manual && keep)
    const assignee = pinned ? (keep ? issue.assignee : undefined) : owner(ticket, agents)
    if (
      issue.ticket === ticket.id &&
      issue.deliveryPhase === ticket.phase &&
      issue.column === column &&
      issue.deliveryBlock === block &&
      issue.description === description &&
      !revised &&
      issue.assignee === assignee
    )
      continue
    const changes = []
    const card = {
      ...issue,
      ticket: ticket.id,
      column,
      description,
      deliveryChanges,
      deliveryPhase: ticket.phase,
    }
    if (!existing && !manual) card.kind = ticket.audit ? 'bug' : 'story'
    if (issue.ticket !== ticket.id) {
      changes.push(issue.ticket ? 'Linked correction' : 'Linked comparison')
      const previous = new Set([...(issue.previousTickets ?? []), ...ids.slice(1)])
      if (previous.size) card.previousTickets = [...previous]
    }
    if (existing && issue.description !== description) changes.push('Removed private excerpts')
    if (revised) changes.push('Updated delivery instructions')
    if (pinned) card.manualAssignee = true
    if (assignee) card.assignee = assignee
    else delete card.assignee
    if (issue.assignee !== assignee) {
      const person = assignee && eligible(agents, assignee, true)
      changes.push(person ? 'Assigned to ' + person.name : 'Cleared previous assignment')
    }
    if (block) card.deliveryBlock = block
    else delete card.deliveryBlock
    if (column === 'done' && card.blocked) {
      delete card.blocked
      changes.push('Cleared blocker on local delivery')
    }
    if (issue.deliveryPhase !== ticket.phase || issue.column !== column)
      changes.push('Comparison ' + ticket.phase + ' → ' + column)
    const updated = record(card, now, 'Factory', changes.join(' · '))
    next = {
      ...next,
      revision: board.revision + 1,
      issues:
        existing || manual
          ? next.issues.map((row) => (row === issue ? updated : row))
          : [...next.issues, updated],
    }
  }
  return next
}
