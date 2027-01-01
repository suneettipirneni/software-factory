import type { Ticket } from '../../shared/production/contracts.ts'
import { teamMembers } from '../../shared/production/staffing.ts'
import { ticketLabel } from '../production/desk.ts'
import { managerReview } from '../production/reviews.ts'
import type { Stage, Task } from './types.ts'

// A team run has one durable identity, the admitted ticket. Never mirror it
// into the standalone job scheduler or give its workers independent controls.
const stages: Record<Ticket['phase'], Stage | null> = {
  backlog: null,
  researching: 'Planning',
  building: 'Building',
  paused: 'Planning',
  decision: 'Review',
  choice: 'Review',
  queued: 'Review',
  failed: 'Review',
  returned: 'Review',
  landed: 'Done',
  cancelled: 'Done',
  rejected: 'Done',
}

export function hasTeamSession(ticket?: Ticket) {
  return !!ticket && (ticket.conversational || !!ticket.boardIssue) && stages[ticket.phase] !== null
}
export function teamSessions(tickets: Ticket[], repo?: string) {
  if (!repo) return []
  const superseded = new Set(tickets.map((t) => t.previous))
  return tickets.flatMap((ticket) => {
    if (!hasTeamSession(ticket)) return []
    const { phase, turn, worklog, crew } = ticket
    const active = !superseded.has(ticket.id) && (phase === 'researching' || phase === 'building')
    const testing =
      active && turn && ['review', 'acceptance', 'adversary', 'browser'].includes(turn.kind)
    const stage: Stage | null = superseded.has(ticket.id)
      ? 'Done'
      : testing
        ? 'Testing'
        : phase === 'paused' && ticket.pausedFrom
          ? stages[ticket.pausedFrom]
          : stages[phase]
    if (!stage) return []
    const members = teamMembers(crew)
    const people = active
      ? (turn?.participants ?? members).filter((p) => turn?.agents.includes(p.id))
      : []
    const owner = managerReview(ticket)?.lead ?? crew?.delivery?.name ?? crew?.lead?.name ?? 'Team'
    const label = people.map((p) => p.name).join(' & ') || owner
    const status = superseded.has(ticket.id)
      ? 'Revised'
      : testing
        ? 'Testing'
        : managerReview(ticket)
          ? 'Paused'
          : ticketLabel(ticket)
    const last = worklog?.at(-1)
    const createdAt = worklog?.[0]?.at
    const seconds = createdAt && last ? Math.max(0, Math.floor((last.at - createdAt) / 1000)) : 0
    const code = ticket.boardIssue || 'Team · ' + ticket.id.slice(0, 8)
    return [
      {
        ticket,
        repo,
        stage,
        active,
        code,
        label,
        status,
        members,
        createdAt,
        seconds,
        source: 'Codex' as const,
        title: ticket.title,
      },
    ]
  })
}
export type TeamSession = ReturnType<typeof teamSessions>[number]
export type SessionRow = TeamSession | Task
export function onPage(row: TeamSession, page: string) {
  return page === 'Sessions' ? row.stage !== 'Done' : page === 'History' && row.stage === 'Done'
}
export function teamMatches(row: TeamSession, filter: string) {
  const t = row.ticket
  switch (filter) {
    case 'Active':
    case 'Live':
      return row.active
    case 'Blocked':
      return (t.phase === 'failed' && !managerReview(t)) || t.phase === 'returned'
    case 'Failed':
      return t.phase === 'failed' && !managerReview(t)
    case 'Paused':
      return t.phase === 'paused' || !!managerReview(t)
    case 'Failed commands':
      return !!t.worklog?.some((r) => r.kind === 'failed')
    case 'Interrupted':
      return t.phase === 'cancelled'
    case 'Approved':
      return t.phase === 'landed'
    case 'With changes':
      return !!(
        t.result?.patch ||
        t.result?.alternatives?.length ||
        t.drafts?.copies.some((c) => c?.patch)
      )
    default:
      return filter === 'All' || filter === row.source || filter === row.stage
  }
}
export function sessionText(row: TeamSession) {
  const { ticket: t } = row
  return [
    row.code,
    t.id,
    row.repo,
    t.title,
    t.claim,
    t.source,
    row.status,
    ...row.members.map((p) => p.name),
    ...(t.worklog ?? []).map((r) => r.text),
  ]
    .join(' ')
    .toLowerCase()
}
