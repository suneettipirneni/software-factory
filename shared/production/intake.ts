import type { Origin, Ticket } from './contracts.ts'

export type AcceptanceTarget = Pick<Ticket, 'goal' | 'principle' | 'verify' | 'audit' | 'budget'>

export function duplicateKey(text: string) {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

// Intake may link a second report to active work. Match the same record
// after saving even if no ticket was created and the list did not move.
export function activeClaim<T extends Pick<Ticket, 'claim' | 'phase'>>(
  tickets: readonly T[],
  claim: string,
) {
  // Paths, literals and indentation in claims and Team excerpts are significant.
  const key = claim.trim()
  return tickets.find(
    (ticket) =>
      !['rejected', 'returned', 'landed'].includes(ticket.phase) && ticket.claim.trim() === key,
  )
}

export function sameTarget(ticket: AcceptanceTarget, target: AcceptanceTarget) {
  return (
    ticket.audit === target.audit &&
    ticket.budget?.name === target.budget?.name &&
    ticket.budget?.maxMs === target.budget?.maxMs &&
    ticket.verify === target.verify.trim() &&
    ticket.goal === target.goal.trim() &&
    ticket.principle === target.principle.trim()
  )
}

export function sameRoster(ticket: Pick<Ticket, 'models'>, requested: Pick<Ticket, 'models'>) {
  return (
    ticket.models.length === requested.models.length &&
    ticket.models.every((model, index) => model === requested.models[index])
  )
}

// Display labels need not be unique. An identity can have only one snapshot
// per ticket, so an offset change or a replaced session requires a decision.
export function originStatus(
  ticket: Pick<Ticket, 'origins'>,
  origin: Origin,
): 'new' | 'linked' | 'conflict' {
  for (const saved of ticket.origins ?? []) {
    if (saved.kind === 'session' && origin.kind === 'session' && saved.session === origin.session)
      return saved.job === origin.job ? 'linked' : 'conflict'
    if (saved.kind !== 'team' || origin.kind !== 'team') continue
    const before = saved.thread
    const after = origin.thread
    if (before.selected !== after.selected) continue
    const same =
      before.root === after.root &&
      before.channel === after.channel &&
      before.messages.length === after.messages.length &&
      before.messages.every((message, index) => {
        const next = after.messages[index]
        return (
          message.id === next.id &&
          message.author === next.author &&
          message.created === next.created &&
          message.body === next.body &&
          message.excerptStart === next.excerptStart
        )
      })
    return same ? 'linked' : 'conflict'
  }
  return 'new'
}
