import type { Goal } from '../../shared/loops.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import { ticketLabel } from '../production/desk.ts'

const rank: Record<Ticket['phase'], number> = {
  choice: 0,
  decision: 0,
  returned: 0,
  failed: 0,
  cancelled: 1,
  paused: 1,
  researching: 1,
  building: 1,
  backlog: 2,
  queued: 2,
  rejected: 4,
  landed: 4,
}

// A correction keeps the original evidence accessible but takes its place in triage.
export function deliveries(goals: Goal[], tickets: Ticket[]) {
  const replaced = new Set(tickets.map((t) => t.previous))
  const builds = tickets.map((ticket) => ({
    kind: 'comparison' as const,
    id: ticket.id,
    title: ticket.title,
    ticket,
    label: replaced.has(ticket.id) ? 'Correction opened' : ticketLabel(ticket),
    priority: replaced.has(ticket.id) ? 4 : rank[ticket.phase],
  }))
  const team = goals.map((goal) => ({
    kind: 'team' as const,
    goal,
    id: goal.id,
    title: goal.title,
    priority: goal.proposal || goal.status === 'review' ? 0 : goal.status === 'running' ? 1 : 3,
  }))
  return [...builds, ...team].sort((a, b) => a.priority - b.priority)
}
export type Delivery = ReturnType<typeof deliveries>[number]
