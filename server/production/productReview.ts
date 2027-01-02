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
  rechecks: readonly { summary: string; narrow: boolean }[] = [],
) {
  const journey = run.journey ?? checkJourney
  delete ticket.productReview
  delete ticket.qaBrowser
  const runs = new Set<string>()
  // Reproduce every distinct failure in its own fresh browser. A failure
  // on one width doesn't require another generic pass at the other width.
  async function inspectWidth(narrow: boolean) {
    const cases = [...new Set(rechecks.filter((r) => r.narrow === narrow).map((r) => r.summary))]
    let result = await inspect(narrow, cases[0])
    for (const summary of cases.slice(1)) {
      if (result.finding.verdict !== 'passed' || !result.session) break
      result = await inspect(narrow, summary)
    }
    return result
  }
  async function inspect(narrow: boolean, repeat?: string) {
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
        repeat,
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
  const { finding: desktop, session: first } = await inspectWidth(false)
  if (desktop.verdict !== 'passed' || !first) return desktop
  const { finding: challenge, session, prior } = await inspectWidth(true)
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
