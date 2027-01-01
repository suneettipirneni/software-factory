import type { ChannelRead, Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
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
) {
  const { crew, worklog: rows, id, phase, startRevision } = ticket
  if (!rows || !crew || !source.replyTo || visible.get(source.seq) !== source) return
  const parent = visible.get(source.replyTo)
  const member = teamMembers(crew).find((m) => m.id === parent?.agent && m.name === parent.name)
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
  const related = [...visible.values()]
    .filter(
      (r) =>
        !thread.includes(r) &&
        (r.replyTo === parent.seq || (r.agent === member.id && r.kind === 'finding')),
    )
    .slice(-4)
  const target = id + '/' + source.seq
  trace.agent = member.name
  trace.target = source.seq
  trace.context = thread.map((r) => r.seq)
  trace.earlier = related.map((r) => r.seq)
  const context = JSON.stringify({
    issue: publicText(ticket.title),
    teammate: {
      name: member.name,
      role: member.jobTitle ?? member.role,
      expertise: member.expertise,
    },
    earlier: related.map((r) => ({ from: r.name, message: r.text })),
    messages: thread.map((r) => ({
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
      !member
    )
      return false
    const emoji = isReactionEmoji(message)
    if (!emoji && rows.some((r) => r.text === message)) return false
    // Delivery still reaches active workers through their own cursors. A
    // background response cannot recursively launch another background read.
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
  return { context, member, target, deliver }
}
