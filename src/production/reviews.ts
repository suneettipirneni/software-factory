import { landingPause } from '../../shared/production/contracts.ts'
import { sharedPatch } from '../../shared/production/candidates.ts'
import { ticketLabel } from './desk.ts'
import type { ProductionState, Ticket } from '../../shared/production/contracts.ts'

export type ReviewItem = {
  kind: 'ticket' | 'landing' | 'trial'
  id: string
  title: string
  action: string
  detail: string
  failed: boolean
  keywords: string
}

// A checkpoint is evidence of saved work, never a passing result. Keep access
// failures and customer decisions in the inbox even if a copy was saved.
export function managerReview(ticket: Ticket) {
  const { crew, drafts } = ticket
  if (
    ticket.phase !== 'failed' ||
    !ticket.conversational ||
    !crew?.lead ||
    !drafts ||
    drafts.base !== ticket.base ||
    ticket.error?.startsWith('Blocked:') ||
    ticket.pendingBrowser ||
    ticket.approval ||
    ticket.handover
  )
    return
  // Absent slots come back from storage as null.
  const saved = drafts.copies.filter((copy) => copy?.patch.trim()).length
  if (!saved) return
  return { lead: crew.lead.name, saved }
}

const work: Partial<Record<Ticket['phase'], string>> = {
  decision: 'Review research',
  failed: 'Review failure',
  returned: 'Plan correction',
}

// One inbox entry per decision. The whole batch is one decision even if
// several winning builds are queued behind the commit under test.
export function reviewItems(data?: ProductionState): ReviewItem[] {
  if (!data) return []
  const items: ReviewItem[] = []
  const { tickets, trials, landing } = data
  const superseded = new Set(tickets.map((ticket) => ticket.previous))
  for (const ticket of tickets) {
    const { id, title, phase, verify, claim, sources, error } = ticket
    const action =
      phase === 'queued' && ticket.approval && !landingPause(data)
        ? 'Ready to merge'
        : phase === 'choice'
          ? ticketLabel(ticket)
          : phase === 'decision' && !ticket.research && ticket.error
            ? 'Answer Lead'
            : work[phase]
    if (superseded.has(id) || !action || managerReview(ticket)) continue
    const failed = phase === 'failed' || phase === 'returned'
    items.push({
      kind: 'ticket',
      id,
      title,
      failed,
      action,
      detail:
        error ||
        (phase === 'choice'
          ? (sharedPatch(ticket.result) ? 'Identical builds · ' : 'Two passing builds · ') + verify
          : verify),
      keywords: [phase, claim, verify, ...sources].join(' '),
    })
  }
  for (const trial of trials) {
    if (trial.phase !== 'won' && trial.phase !== 'failed') continue
    items.push({
      kind: 'trial',
      id: trial.id,
      title: trial.reason,
      failed: trial.phase === 'failed',
      action: trial.phase === 'won' ? 'Review winning edit' : 'Review failed trial',
      detail:
        '/' +
        trial.skill +
        ' · ' +
        (trial.error ||
          trial.tasks.length + ' test ' + (trial.tasks.length === 1 ? 'task' : 'tasks')),
      keywords: trial.tasks.map((t) => t.task + ' ' + t.verify).join(' '),
    })
  }
  const { active, phase, queue, tip, branch } = landing
  if (
    !landingPause(data) &&
    queue.length &&
    !(
      queue.length === 1 &&
      tickets.some((t) => t.id === queue[0].id && t.approval && t.phase === 'queued')
    )
  ) {
    const count = queue.length
    const action =
      phase === 'checking'
        ? 'Add check results'
        : phase === 'ready'
          ? 'Verify manual merge'
          : phase === 'cancelled' || phase === 'failed'
            ? 'Retry batch'
            : 'Prepare batch'
    items.unshift({
      kind: 'landing',
      id: 'landing',
      action,
      failed: phase === 'failed',
      title: 'Landing queue · ' + count + (count === 1 ? ' change' : ' changes'),
      detail: active
        ? active.checks.length +
          ' of 3 checks · ' +
          (queue.find((c) => active.candidateIds.includes(c.id))?.title ?? queue[0].title)
        : queue[0].title,
      keywords: [
        phase,
        tip,
        branch,
        active?.commit,
        ...queue.map((c) => c.title + ' ' + c.verify),
      ].join(' '),
    })
  }
  return items
}

export function matchesReview(item: ReviewItem, filter: string) {
  return (
    ['All', 'Decisions', 'Review', 'Local'].includes(filter) || (item.failed && filter === 'Failed')
  )
}

export function searchReviews(items: ReviewItem[], query: string) {
  const term = query.toLowerCase().trim()
  return term
    ? items.filter((item) =>
        [item.title, item.action, item.detail, item.kind, item.keywords]
          .join(' ')
          .toLowerCase()
          .includes(term),
      )
    : items
}
