import type { Ticket } from '../../shared/production/contracts.ts'
import type { Specialist } from '../../shared/production/staffing.ts'
import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import { publicText, publishResponse } from './activity.ts'

// After the ballots close, carry the manager's public question into the
// desktop browser. A social acknowledgment is not a browser observation.
export function qaHandoff(ticket: Ticket, tester: Specialist | undefined, narrow: boolean) {
  const { crew, worklog: rows, startRevision, id } = ticket
  if (narrow || !ticket.conversational || !rows || !crew || !tester || ticket.phase !== 'building')
    return
  const { messages, parents } = issueExchanges(rows)
  const answered = (seq: number) =>
    rows.some(
      (r) => r.agent === tester.id && r.stage === 'QA' && r.replyTo === seq && r.kind === 'reply',
    )
  const since =
    rows.findLast((r) => r.agent === tester.id && r.kind === 'started' && r.stage === 'Build')
      ?.seq ?? 0
  const questions = [...messages.values()].filter((r) => {
    if (r.seq <= since) return false
    if (r.stage !== 'Build' || answered(r.seq)) return false
    if (![crew.quality, crew.lead].some((m) => m && m.id === r.agent && m.name === r.name))
      return false
    const parent = parents.get(r)
    return (
      (r.kind === 'reply' &&
        parent &&
        crew.reviewers.some((m) => m.id === parent.agent && m.name === parent.name)) ||
      (r.kind === 'handoff' &&
        r.to === tester.name &&
        crew.reviewers.filter((m) => m.name === r.to).length === 1)
    )
  })
  const snapshots = questions
    .filter((r) => publicText(r.text))
    .slice(-4)
    .map((r) => {
      const parent = parents.get(r)
      return { question: { ...r }, original: parent && { ...parent } }
    })
  if (!snapshots.length) return
  return {
    suggestions: snapshots.map(({ question, original }) => ({
      seq: question.seq,
      from: question.name,
      message: publicText(question.text),
      respondingTo: original && { from: original.name, message: publicText(original.text) },
    })),
    observed(run: string, signal: AbortSignal, seq: number, summary: string) {
      const entry = snapshots.find((r) => r.question.seq === seq)
      if (!entry) return false
      const { question: snapshot, original } = entry
      if (original) {
        const current = issueExchanges(rows).messages.get(original.seq)
        if (
          !current ||
          current.text !== original.text ||
          current.agent !== original.agent ||
          current.name !== original.name
        )
          return false
      }
      const session = ticket.qaBrowser
      if (
        signal.aborted ||
        ticket.phase !== 'building' ||
        ticket.id !== id ||
        ticket.crew !== crew ||
        ticket.startRevision !== startRevision ||
        ticket.worklog !== rows ||
        answered(snapshot.seq) ||
        !session ||
        !session.live ||
        session.run !== run ||
        session.narrow ||
        session.tester !== tester.name ||
        !session.actions
      )
        return false
      return !!publishResponse(rows, 'QA', tester, snapshot, 'reply', summary, undefined, false)
    },
  }
}
