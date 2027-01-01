import type { QaLayout, Ticket } from '../../shared/production/contracts.ts'

// The same suite runs more than once. Report only the final chosen version
// and only use counts when both independent reviewer summaries agree.
export function reviewSummary(ticket: Ticket) {
  const { result, acceptance } = ticket
  if (!result) return
  const selected = acceptance?.candidate ?? result.winner ?? 0
  const reviews = result.evidence.filter(
    (e) =>
      e.candidate === selected &&
      e.round === result.rounds &&
      e.role === 'reviewer' &&
      e.exitCode === 0 &&
      !e.regression,
  )
  if (reviews.length !== 2) return
  if (ticket.independentSessions) {
    if (
      ![2, 3].every((slot) =>
        reviews.some((r) => r.reviewerSlot === slot && r.model === ticket.models[slot]),
      )
    )
      return
  } else if (reviews[0].model === reviews[1].model) return
  const counts = reviews.map((review) => Number(review.output.match(/^[ℹ#] pass (\d+)\s*$/m)?.[1]))
  const [count] = counts
  return count && count === counts[1]
    ? 'Both reviewers independently passed ' + count + (count === 1 ? ' test.' : ' tests.')
    : 'Both reviewers independently ran the checks successfully.'
}

export function handoverSummary(ticket: Ticket) {
  const { result, acceptance } = ticket
  if (!result) return
  const report = result.reports
    ?.findLast((row) => row.candidate === (acceptance?.candidate ?? result.winner ?? 0))
    ?.text.trim()
  const text =
    acceptance?.summary ??
    report
      ?.split('\n')[0]
      .replace(/[*\x60#]/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  // Technical comparison notes remain available in Goals.
  return text
    ?.split(/(?<=[.!?])\s+/)
    .filter((s) => !/\bcandidate [01ab]\b/i.test(s))
    .join(' ')
    .slice(0, 350)
}

export function layoutSummary(layout: QaLayout) {
  const issues = {
    viewport: 'no device-width viewport',
    language: 'missing page language',
    overflow: 'content extends off-screen',
    'small-controls': 'small primary control',
  }
  if (!layout.warnings.length) return 'Opening layout at 320px passed four basic checks.'
  return 'Opening layout at 320px · ' + layout.warnings.map((key) => issues[key]).join(', ') + '.'
}
