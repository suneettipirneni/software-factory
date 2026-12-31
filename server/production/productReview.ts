import type { Candidate } from '../../shared/production/candidates.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import { checkJourney, type BrowserRun } from './qaSession.ts'

// Each reviewer starts from the same immutable HTML in an empty browser.
// The second receives no first review transcript or expectations.
export async function reviewJourneys(
  ticket: Ticket,
  candidate: Candidate,
  html: string,
  run: BrowserRun & { journey?: typeof checkJourney },
  repeat?: string,
  repeatNarrow = false,
) {
  const journey = run.journey ?? checkJourney
  delete ticket.productReview
  delete ticket.qaBrowser
  const desktop = await journey(ticket, candidate, html, run, repeatNarrow ? undefined : repeat)
  run.check()
  const first = currentSession(ticket)
  if (desktop.verdict !== 'passed') return desktop
  if (!first || first.narrow || first.live || first.candidate !== candidate || first.actions < 1)
    return incomplete
  // If a reviewer ran out of room mid-flow, re-open only its viewport once.
  // Never retry a defect into a pass or retry an unavailable browser.
  const challengeAtPhoneWidth = async () => {
    delete ticket.qaBrowser
    const finding = await journey(
      ticket,
      candidate,
      html,
      run,
      repeatNarrow ? repeat : undefined,
      true,
    )
    run.check()
    return { finding, session: currentSession(ticket) }
  }
  let { finding: challenge, session } = await challengeAtPhoneWidth()
  let prior: { run: string; summary: string } | undefined
  if (
    challenge.verdict === 'inconclusive' &&
    session?.narrow &&
    !session.live &&
    session.actions >= 2 &&
    session.candidate === candidate &&
    session.run !== first.run
  ) {
    prior = { run: session.run, summary: challenge.summary }
    run.progress('The phone review was incomplete. Rechecking the same app in a fresh browser.')
    run.check()
    const retry = await challengeAtPhoneWidth()
    challenge = retry.finding
    session = retry.session
  }
  if (
    !session ||
    !session.narrow ||
    session.live ||
    session.run === first.run ||
    session.run === prior?.run ||
    session.candidate !== candidate ||
    (challenge.verdict === 'passed' && session.actions < 2)
  )
    return incomplete
  ticket.productReview = {
    candidate,
    mode: 'narrow',
    ...challenge,
    ...(prior ? { prior } : {}),
    reviewer: session.tester,
    run: session.run,
    desktop: {
      run: first.run,
      actions: first.actions,
      summary: desktop.summary,
      tester: first.tester,
    },
  }
  return challenge
}
function currentSession(ticket: Ticket) {
  return ticket.qaBrowser
}
const incomplete = {
  verdict: 'inconclusive',
  summary: 'Independent browser evidence is incomplete. Recheck this version.',
} as const
