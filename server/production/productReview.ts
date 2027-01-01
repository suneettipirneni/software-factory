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
  const runs = new Set<string>()
  async function inspect(narrow: boolean) {
    let prior: { run: string; summary: string } | undefined
    let actions = -1
    const incompleteSteps = new Set<string>()
    for (;;) {
      run.signal.throwIfAborted()
      run.check()
      delete ticket.qaBrowser
      const finding = await journey(
        ticket,
        candidate,
        html,
        { ...run, remaining: prior?.summary },
        repeatNarrow === narrow ? repeat : undefined,
        narrow,
      )
      run.check()
      run.signal.throwIfAborted()
      const session = currentSession(ticket)
      if (
        !session ||
        !!session.narrow !== narrow ||
        session.live ||
        session.candidate !== candidate ||
        !session.run ||
        runs.has(session.run)
      )
        return { finding: finding.verdict === 'inconclusive' ? finding : incomplete }
      runs.add(session.run)
      if (finding.verdict === 'passed' && session.actions < (narrow ? 2 : 1))
        return { finding: incomplete }
      if (
        finding.verdict !== 'inconclusive' ||
        !('continue' in finding && finding.continue) ||
        session.actions <= actions ||
        incompleteSteps.has(finding.summary)
      )
        return { finding, session, prior }
      incompleteSteps.add(finding.summary)
      actions = session.actions
      prior = { run: session.run, summary: finding.summary }
      run.progress('QA requested a fresh browser to finish checking the same version.')
    }
  }
  const { finding: desktop, session: first } = await inspect(false)
  if (desktop.verdict !== 'passed' || !first) return desktop
  const { finding: challenge, session, prior } = await inspect(true)
  if (!session) return challenge
  ticket.productReview = {
    candidate,
    mode: 'narrow',
    ...challenge,
    ...(prior ? { prior } : {}),
    reviewer: session.tester,
    run: session.run,
    desktop: {
      run: first.run,
      api: first.api,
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
