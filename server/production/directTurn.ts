import type { ChannelRead, Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import { operatorMailbox, type IssuePeople } from './issuePeople.ts'
import { earlierContext } from './roomHistory.ts'
import { teamMembers } from '../../shared/production/staffing.ts'
import { isReactionEmoji } from '../../shared/teamUpdate.ts'
import { publicText, publishResponse } from './activity.ts'

// A public conversation is separate from the private comparison worker.
// The named recipient gets their own thread plus their public observations.
// No ballot, workspace, tool session, approval or side-effect capability.
export function directTurn(
  ticket: Ticket,
  source: WorkUpdate,
  visible: Map<number, WorkUpdate>,
  trace: ChannelRead,
  people: IssuePeople,
  ping?: string,
  observation?: WorkUpdate,
) {
  const { crew, worklog: rows, id, phase, startRevision } = ticket
  if (!rows || !crew || !source.replyTo || visible.get(source.seq) !== source) return
  const parent = visible.get(source.replyTo)
  const member = teamMembers(crew).find((m) =>
    ping ? m.id === ping : m.id === parent?.agent && m.name === parent.name,
  )
  if (!member || !parent || member.id === source.agent) return
  const answered = () =>
    rows.some((r) => r.agent === member.id && r.replyTo === source.seq && r.kind !== 'reaction')
  if (answered()) return
  const thread = [source, parent]
  let cursor = parent
  while (cursor.replyTo && thread.length < 8) {
    const before = visible.get(cursor.replyTo)
    if (!before) break
    thread.push(before)
    cursor = before
  }
  thread.reverse()
  const publicRows = [...visible.values()]
  const local = publicRows
    .filter(
      (r) =>
        !thread.includes(r) &&
        (r.replyTo === parent.seq || (r.agent === member.id && r.kind === 'finding')),
    )
    .slice(-4)
  // A correction may be a reply in a parallel thread with no vocabulary
  // in common with the question. Keep the channel around the question and
  // the latest conversation if the reader was queued behind other people.
  const index = publicRows.indexOf(source)
  const nearby = publicRows.slice(Math.max(0, index - 4), index)
  const neighbors = new Set(local)
  if (observation && !thread.includes(observation)) neighbors.add(observation)
  for (const row of [...nearby, ...publicRows.slice(-4)]) {
    if (thread.includes(row) || row.kind !== 'reply') continue
    if (row.replyTo !== undefined) {
      const question = visible.get(row.replyTo)
      if (question && !thread.includes(question)) neighbors.add(question)
    }
    neighbors.add(row)
  }
  // A handoff often starts a new thread about an older finding. Resolve
  // that context from the public conversation, never the private trial.
  const relevant = earlierContext(
    publicRows,
    new Set([...thread, ...neighbors].map((r) => r.seq)),
    source.text + ' ' + parent.text,
    member.name,
  )
  const related = [...neighbors, ...relevant].sort((a, b) => a.seq - b.seq)
  const target = id + '/' + source.seq
  trace.agent = member.name
  trace.target = source.seq
  trace.context = thread.map((r) => r.seq)
  trace.earlier = related.map((r) => r.seq)
  const human = () =>
    operatorMailbox(member.id, () => people(true), publicText)
      .read()
      .slice(-3)
      .map(({ from, message }) => ({ from, message }))
  const steering = human()
  const seen = new Set([...trace.context, ...trace.earlier])
  const changed = () => {
    if (
      answered() ||
      ticket.crew !== crew ||
      ticket.worklog !== rows ||
      ticket.phase !== phase ||
      ticket.startRevision !== startRevision
    )
      return false
    // Re-read if a teammate answered a question we relied on while we
    // were composing. Unrelated progress and emoji never cause a retry.
    return (
      rows.some(
        (row) =>
          row.kind === 'reply' &&
          row.replyTo !== undefined &&
          seen.has(row.replyTo) &&
          !visible.has(row.seq),
      ) || JSON.stringify(steering) !== JSON.stringify(human())
    )
  }
  const canWaitForFinding = !observation && ticket.turn?.agents.includes(member.id) === true
  const context = JSON.stringify({
    canWaitForFinding,
    independentReview: ticket.turn?.kind === 'review',
    newObservation: observation?.seq,
    recentHumanMessages: steering,
    issue: publicText(ticket.title),
    mentioned: !!ping && (!observation || source.text.includes('@')),
    available: teamMembers(crew)
      .filter((m) => m.id !== member.id)
      .map((m) => m.name),
    teammate: {
      name: member.name,
      role: member.jobTitle ?? member.role,
      expertise: member.expertise,
    },
    earlier: related.map((r) => ({
      seq: r.seq,
      from: r.name,
      to: r.to,
      replyTo: r.replyTo,
      message: r.text,
    })),
    messages: thread.map((r) => ({
      seq: r.seq,
      replyTo: r.replyTo,
      from: r.name,
      to: r.to,
      message: r.text,
      target: r === source ? target : undefined,
    })),
    newTargets: [target],
  })
  const snapshot = { ...source }
  const original = { ...parent }
  const deliver = (message: string) => {
    if (
      ticket.id !== id ||
      ticket.crew !== crew ||
      ticket.worklog !== rows ||
      ticket.startRevision !== startRevision ||
      ticket.phase !== phase ||
      !['building', 'researching'].includes(phase) ||
      answered() ||
      parent?.text !== original.text ||
      parent.agent !== original.agent ||
      parent.name !== original.name ||
      !rows.includes(parent) ||
      !teamMembers(ticket.crew).some((m) => m.id === member.id && m.name === member.name)
    )
      return false
    const emoji = isReactionEmoji(message)
    if (!emoji && rows.some((r) => r.text === message)) return false
    // Delivery reaches active workers through their own cursors. The room
    // separately decides whether a follow-up needs its original addressee.
    return !!publishResponse(
      rows,
      snapshot.stage,
      member,
      snapshot,
      emoji ? 'reaction' : 'reply',
      message,
      undefined,
      false,
    )
  }
  return { context, member, target, deliver, changed, canWaitForFinding }
}
