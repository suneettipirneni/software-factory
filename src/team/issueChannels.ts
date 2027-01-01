import type { TeamPost } from '../../shared/contracts.ts'
import type { Ticket } from '../../shared/production/contracts.ts'

export type IssueChannel = {
  anchor: TeamPost
  ticket: Ticket
  issue: string
}

// Rebuild the room from admitted work, even before its first worklog event.
// Only real messages go in the journal. A retry or revision keeps the room.
export function issueChannels(project: string | undefined, posts: TeamPost[], tickets: Ticket[]) {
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
  const revised = new Set(tickets.map((t) => t.previous))
  for (const ticket of tickets) {
    const issue = ticket.boardIssue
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
