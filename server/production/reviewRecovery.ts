import { createHash } from 'node:crypto'
import type { Ticket, TicketDrafts } from '../../shared/production/contracts.ts'

// Older checkpoints predate per-version assignments. Only restore a seat
// from the exact reviewed patch and finding after compatibleDrafts validated
// the checkpoint. No verdict or test evidence carries over.
export function restoreAssignment(ticket: Ticket, repair: TicketDrafts['repair']) {
  if (!repair || repair.target !== undefined || !repair.seed || !repair.finding) return repair
  const last = ticket.attempts?.at(-1)
  if (
    !last ||
    !['Acceptance review', 'Browser QA', 'Product review'].includes(last.stage) ||
    last.error !== repair.finding ||
    (last.candidate !== 0 && last.candidate !== 1)
  )
    return repair
  const result = last.result
  if (
    result?.verdict !== 'winner' ||
    result.winner !== last.candidate ||
    result.patch !== repair.seed
  )
    return repair
  return { ...repair, target: last.candidate }
}

// Only customer-facing findings from this ticket belong in the builder's
// regression checklist. Never forward failed commands, votes or peer patches.
export function repairHistory(
  attempts: Pick<NonNullable<Ticket['attempts']>[number], 'stage' | 'error' | 'cases'>[] = [],
) {
  const reviews = attempts.filter((a) =>
    ['Product review', 'Acceptance review', 'Browser QA'].includes(a.stage),
  )
  const latest = reviews.at(-1)
  const current = latest ? [latest.error, ...(latest.cases ?? [])].map((text) => text.trim()) : []
  const earlier: string[] = []
  const seen = new Set(current)
  let remaining = 3200
  for (let i = reviews.length - 2; i >= 0 && remaining > 0; i--) {
    for (const item of [reviews[i].error, ...(reviews[i].cases ?? [])]) {
      const text = item.trim()
      if (!remaining || !text || seen.has(text)) continue
      seen.add(text)
      const excerpt = text.slice(0, Math.min(remaining, 600))
      earlier.push(excerpt)
      remaining -= excerpt.length
    }
  }
  return { count: reviews.length, earlier, current }
}

// A new plan or comparison has no live repair brief. Include the newest
// report as well, without transferring a verdict, candidate or patch.
export function retryObservations(history: ReturnType<typeof repairHistory>) {
  const observations: string[] = []
  let remaining = 3200
  for (const text of new Set([...history.current, ...history.earlier])) {
    if (!text) continue
    if (remaining < 80 && text.length > remaining) break
    const excerpt = text.slice(0, Math.min(remaining, 600))
    observations.push(excerpt)
    remaining -= excerpt.length
  }
  return observations
}

// A fresh baseline can supersede the research report between approval and
// the next build. Carry the winning version's obligations through both phases,
// never its verdict, even when its draft conflicts with the new checkout.
export function revalidationChecks(ticket: Ticket) {
  const attempts = ticket.attempts ?? []
  const reviewed = attempts.findLast((a) => a.stage === 'Revalidation')
  if (!reviewed) return
  const cases =
    reviewed.result?.evidence
      .filter((e) => e.candidate === reviewed.candidate)
      .flatMap((e) => [...(e.failedCases ?? []), ...(e.replayed ?? [])]) ?? []
  const rechecks = new Map<string, { summary: string; narrow: boolean }>()
  for (const attempt of attempts) {
    if (!attempt.browser) continue
    const step = { summary: attempt.error, narrow: attempt.browser === 'narrow' }
    rechecks.set(JSON.stringify(step), step)
  }
  return { requiredCases: [...new Set(cases)], rechecks: [...rechecks.values()] }
}

// A repeated failure calls for a different diagnosis, not a second vote on the same result.
// Checkpoint these keys with the repair so a restart cannot reset the progress test.
export function repairDecision(
  previous: Set<string>,
  review: {
    stage: string
    browser?: 'narrow' | 'desktop'
    patch: string
    summary: string
    blocked?: boolean
  },
  staffed: boolean,
) {
  const { stage, browser, patch, summary } = review
  if (review.blocked) return { type: 'blocked' } as const
  const digest = createHash('sha256').update(patch).digest('hex')
  const change = JSON.stringify([stage, browser, digest])
  const issue = JSON.stringify([
    stage,
    browser,
    'defect',
    summary.trim().toLowerCase().replace(/\s+/g, ' '),
  ])
  const escalations = [change, issue].map((key) => JSON.stringify(['diagnosis', key]))
  const repeated = previous.has(change) || previous.has(issue)
  if (repeated && (!staffed || escalations.some((key) => previous.has(key))))
    return { type: 'stalled' } as const
  return {
    type: repeated ? 'diagnose' : 'repair',
    checks: new Set([...previous, change, issue, ...(repeated ? escalations : [])]),
  } as const
}
