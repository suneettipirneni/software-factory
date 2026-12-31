import type { Ticket } from './contracts.ts'

// A narrow replay belongs to the second reviewer only. Never pair it with
// desktop evidence from a different build, an older replay or a pending turn.
export function reviewPhase(ticket: Ticket) {
  const { qaBrowser: session, productReview: review, acceptance } = ticket
  if (
    (ticket.productReviewRequired || ticket.localApiRequired) &&
    !review &&
    (session?.verdict === 'passed' || ticket.phase === 'queued' || ticket.phase === 'landed')
  )
    return 'stale'
  if (!session && !review) return 'absent'
  if (session?.live) return ticket.phase === 'building' ? 'running' : 'stale'
  if (review && (!review.summary?.trim() || !['narrow', 'inspection'].includes(review.mode)))
    return 'stale'
  if (review && review.candidate !== acceptance?.candidate) return 'stale'
  if (session && acceptance && session.candidate !== acceptance.candidate) return 'stale'
  if (
    ticket.localApiRequired &&
    review?.verdict === 'passed' &&
    (review.mode !== 'narrow' ||
      (ticket.restartRequired && review.desktop?.api?.restarted !== true) ||
      ![session?.api, review.desktop?.api].every(
        (api) =>
          api &&
          Number.isInteger(api.reads) &&
          api.reads > 0 &&
          Number.isInteger(api.writes) &&
          api.writes > 0,
      ))
  )
    return 'stale'
  if (review?.mode === 'inspection') return session ? 'stale' : review.verdict
  if (review) {
    if (
      !session?.narrow ||
      !review.desktop ||
      !review.desktop.run ||
      !review.desktop.summary?.trim() ||
      !Number.isInteger(review.desktop.actions) ||
      review.desktop.actions < 1 ||
      !Number.isInteger(session.actions) ||
      !review.run ||
      review.run !== session.run ||
      (review.prior &&
        (!review.prior.run ||
          !review.prior.summary?.trim() ||
          review.prior.run === review.run ||
          review.prior.run === review.desktop.run)) ||
      review.desktop.run === session.run ||
      review.verdict !== session.verdict ||
      review.summary !== session.summary ||
      (review.verdict === 'passed' && session.actions < 2)
    )
      return 'stale'
    return review.verdict
  }
  if (session?.narrow && session.verdict === 'passed') return 'stale'
  return session?.verdict ?? (ticket.phase === 'building' ? 'running' : 'inconclusive')
}
