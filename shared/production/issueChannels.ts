import { validChannel } from '../branchDiscussion.ts'
import type { TeamPost } from '../contracts.ts'
import type { Ticket } from './contracts.ts'

export type BoardRooms = {
  project: string
  links: { id: string; ticket: string }[]
}

export type IssueChannel = {
  anchor: TeamPost
  ticket: Ticket
  issue: string
}

// Rebuild the room from admitted work, even before its first worklog event.
// Only real messages go in the journal. A retry or revision keeps the room.
export function issueChannels(
  project: string | undefined,
  posts: TeamPost[],
  tickets: Ticket[],
  board?: BoardRooms,
) {
  const rooms = new Map<string, IssueChannel>()
  if (!project) return rooms
  const named = new Set(
    posts
      .filter(
        (p) =>
          p.repo === project && p.author === 'Factory' && p.body === 'Channel created' && !p.parent,
      )
      .map((p) => p.channel),
  )
  // A public chat goal may have been assigned its issue *after* admission.
  // The reverse link belongs to the board, not the immutable ticket brief.
  const linked = new Map<string, string | null>()
  if (board?.project === project)
    for (const { id, ticket } of board.links) {
      if (/^ISS-[1-9]\d*$/.test(id)) linked.set(ticket, linked.has(ticket) ? null : id)
    }
  const revised = new Set(tickets.map((t) => t.previous))
  for (const ticket of tickets) {
    const threads = ticket.origins?.filter((o) => o.kind === 'team')
    const publicGoal =
      ticket.conversational &&
      threads?.length &&
      threads.every((o) => validChannel.test(o.thread.channel))
    const issue = ticket.boardIssue ?? (publicGoal ? linked.get(ticket.id) : undefined)
    if (!issue || ticket.phase === 'backlog' || revised.has(ticket.id)) continue
    const stem = issue.toLowerCase()
    let channel = stem
    // Existing user-created channels never acquire a steering target.
    for (let i = 1; named.has(channel); i++) channel = stem + '-work' + (i === 1 ? '' : i)
    const source = ticket.origins?.find((o) => o.kind === 'team')
    const anchor: TeamPost = {
      repo: project,
      id: 'issue-session-' + ticket.id,
      channel,
      author: 'Factory',
      created: source?.thread.messages.at(-1)?.created ?? ticket.worklog?.[0]?.at ?? 0,
      body: issue + ' · ' + (ticket.boardSnapshot?.title ?? ticket.title),
    }
    rooms.set(channel, { anchor, issue, ticket })
  }
  return rooms
}
