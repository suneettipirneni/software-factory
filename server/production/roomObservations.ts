import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import type { ChannelRead, Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import { teamMembers } from '../../shared/production/staffing.ts'
import { workAudience } from './roomAudience.ts'

// A deferred read is a reference into the existing public history. It carries
// no private evidence and creates no timer or extra model call while idle.
export function nextObservation(ticket: Ticket, history: ChannelRead[], rows: WorkUpdate[]) {
  if (!ticket.crew || !history.some((h) => h.deferred)) return
  const { messages } = issueExchanges(rows)
  for (const read of history) {
    const wait = read.deferred
    if (!wait || !read.target) continue
    const question = messages.get(read.target)
    const person = teamMembers(ticket.crew).find(
      (m) => m.id === wait.member && m.name === read.agent,
    )
    if (!question || question.kind !== 'reply' || !person || !question.replyTo) continue
    const named = workAudience(ticket.crew, question)
    const recipient = named.length
      ? named.some((m) => m.id === person.id)
      : messages.get(question.replyTo)?.agent === person.id
    if (!recipient) continue
    const newer = rows.filter((r) => r.seq > wait.after && r.agent === person.id)
    if (newer.some((r) => r.kind === 'started' || r.replyTo === question.seq)) continue
    const observation = newer.findLast(
      (r) =>
        r.stage === question.stage &&
        r.name === person.name &&
        (r.kind === 'finding' || r.kind === 'handoff') &&
        r.to !== 'You' &&
        messages.get(r.seq) === r,
    )
    if (observation) return { question, observation, person, read }
  }
}
