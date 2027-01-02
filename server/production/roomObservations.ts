import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import type { PendingObservation, Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import { teamMembers } from '../../shared/production/staffing.ts'
import { workAudience } from './roomAudience.ts'

// A deferred read is a reference into the existing public history. It carries
// no private evidence and creates no timer or extra model call while idle.
export function nextObservation(ticket: Ticket, waits: PendingObservation[], rows: WorkUpdate[]) {
  if (!waits.length) return
  const crew = ticket.crew
  if (!crew) {
    waits.length = 0
    return
  }
  const { messages } = issueExchanges(rows)
  const members = teamMembers(crew)
  // Keep only references still backed by a public thread and its original
  // recipient. A reaction acknowledges the question without answering it.
  const resolve = (wait: PendingObservation) => {
    const question = messages.get(wait.target)
    const person = members.find((m) => m.id === wait.member && m.name === wait.agent)
    if (!question || question.kind !== 'reply' || !person || !question.replyTo) return
    const named = workAudience(crew, question)
    const recipient = named.length
      ? named.some((m) => m.id === person.id)
      : messages.get(question.replyTo)?.agent === person.id
    if (!recipient) return
    const newer = rows.filter((r) => r.seq > wait.after && r.agent === person.id)
    if (
      newer.some(
        (r) => r.kind === 'started' || (r.replyTo === question.seq && r.kind !== 'reaction'),
      )
    )
      return
    const observation = newer.findLast(
      (r) =>
        r.stage === question.stage &&
        r.name === person.name &&
        (r.kind === 'finding' || r.kind === 'handoff') &&
        r.to !== 'You' &&
        messages.get(r.seq) === r,
    )
    return { question, person, observation, wait }
  }
  for (let index = 0; index < waits.length;) {
    const result = resolve(waits[index])
    if (!result) waits.splice(index, 1)
    else if (result.observation) return result
    else index++
  }
}
