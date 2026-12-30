import type { Goal, Step } from '../../shared/loops.ts'
import { acceptanceChecks } from '../../shared/rechecks.ts'
import { sessionCode } from '../../shared/sessionCode.ts'

type Trend = { phase: 'continue' } | { phase: 'pivot' } | { phase: 'stall'; evidence: string }
const proceed: Trend = { phase: 'continue' }

// Compare explicit negative evidence only. Missing reports, new operator input
// and changes in the failed set each start a fresh observation window.
export function acceptanceTrend(g: Goal, review: Step): Trend {
  if (review.cycle < 2 || g.pipeline?.flow?.kind === 'climb') return proceed
  const count = acceptanceChecks(g).length
  function failures(s: Step) {
    if (
      s.outcome !== 'completed' ||
      s.failed ||
      !s.summary?.trim() ||
      !s.job ||
      s.job === g.verificationRetry?.job ||
      s.criteria?.length !== count ||
      s.criteria.some((c) => c.state === 'missing' || !c.evidence.trim())
    )
      return
    return s.criteria.flatMap((c, i) =>
      c.state === 'fail' ? [{ number: i + 1, evidence: c.evidence }] : [],
    )
  }
  const current = failures(review)
  if (!current?.length) return proceed
  const prior = g.steps.findLast((s) => s.role === 'Reviewer' && s.cycle === review.cycle - 1)
  if (!prior?.acceptanceRetry || prior.job === review.job) return proceed
  const previous = failures(prior)
  if (
    previous?.length !== current.length ||
    previous.some((c, i) => c.number !== current[i].number)
  )
    return proceed
  const pivot: Trend = { phase: 'pivot' }
  const first = g.steps.findLast((s) => s.role === 'Reviewer' && s.cycle === review.cycle - 2)
  if (
    prior.acceptanceRetry !== 'pivot' ||
    !first?.acceptanceRetry ||
    new Set([first.job, prior.job, review.job]).size !== 3
  )
    return pivot
  // A constrained prompt or edited Builder proposal can omit the retry brief.
  // Only count a pivot if a completed Builder received every unresolved gap.
  const received = g.steps.some((step) => {
    const receipt = step.recheck
    return (
      step.role === 'Builder' &&
      step.cycle === review.cycle &&
      step.outcome === 'completed' &&
      receipt?.reviewJob === prior.job &&
      current.every((c) => receipt.numbers.includes(c.number))
    )
  })
  if (!received) return pivot
  const original = failures(first)
  if (
    original?.length !== current.length ||
    original.some(
      (c, i) =>
        c.number !== current[i].number ||
        c.evidence !== current[i].evidence ||
        previous[i].evidence !== c.evidence,
    )
  )
    return pivot
  if (
    (first.guidanceRange?.[1] ?? 0) !== g.feedback.length ||
    g.steps.some((s) => s.cycle > first.cycle && s.role === 'Builder' && s.files.length)
  )
    return pivot
  return {
    phase: 'stall',
    evidence: [
      'Reviewer · ' + [first, prior, review].map((s) => sessionCode(s.id)).join(' → '),
      ...current.map((c) => 'Criterion ' + c.number + ' · ' + c.evidence),
    ].join('\n'),
  }
}
