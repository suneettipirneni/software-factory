import type { Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { ComparisonLink } from './comparisonThreads.ts'
import type { Update } from './feed.ts'
import type { TeamPost } from '../../shared/contracts.ts'

export type ActivityFilter = { ticket: string; agent: string; details: boolean }
export type WorkMessage = Update & { activity: WorkUpdate; ticket: Ticket }

// Merge only for presentation. A progress event can't become a proposal,
// reply target, saved post or part of the next prompt.
export function workMessages(
  ticket: Ticket,
  source: TeamPost,
  filter?: ActivityFilter,
): WorkMessage[] {
  const rows = ticket.worklog ?? []
  const current = filter?.ticket === ticket.id ? filter : undefined
  const selected =
    current?.agent && rows.some((row) => row.agent === current.agent) ? current.agent : ''
  const latest = new Map(rows.map((row) => [row.agent, row]))
  const working = ticket.phase === 'researching' || ticket.phase === 'building'
  const recent = new Map<string, string>()
  return rows.flatMap((row) => {
    if (selected && row.agent !== selected) return []
    if (!current?.details) {
      if (row.kind === 'finding') {
        const key = row.stage + '/' + row.agent
        if (recent.get(key) === row.text) return []
        recent.set(key, row.text)
      } else if (
        !['handoff', 'retry', 'blocked'].includes(row.kind) &&
        !(working && ticket.turn?.agents.includes(row.agent) && latest.get(row.agent) === row)
      )
        return []
    }
    return [
      {
        id: 'work-' + ticket.id + '-' + row.seq,
        author: row.name,
        created: row.at,
        body: row.text,
        parent: source.parent,
        channel: source.channel,
        repo: source.repo,
        activity: row,
        ticket,
      },
    ]
  })
}

export function channelTimeline(
  rows: Update[],
  index: Map<TeamPost, ComparisonLink[]>,
  filter?: ActivityFilter | 'search',
): (Update | WorkMessage)[] {
  const activity: WorkMessage[] = []
  const seen = new Set<string>()

  for (const source of rows) {
    for (const { ticket } of index.get(source) ?? []) {
      if (seen.has(ticket.id)) continue
      seen.add(ticket.id)
      const events = workMessages(
        ticket,
        source,
        filter === 'search' ? { ticket: ticket.id, agent: '', details: true } : filter,
      )
      activity.push(...events)
    }
  }
  if (!activity.length) return rows
  // Put issue sign-off after the evidence that informed it.
  const time = (row: Update) => {
    const ticket = index.get(row)?.[0]?.ticket
    return ticket?.boardIssue && ticket.phase !== 'researching' && ticket.phase !== 'building'
      ? (ticket.worklog?.at(-1)?.at ?? row.created)
      : row.created
  }
  return [...activity, ...rows].sort(
    (a, b) => time(a) - time(b) || Number(index.has(a)) - Number(index.has(b)),
  )
}

export function workLabel(ticket: Pick<Ticket, 'title' | 'id' | 'boardIssue'>, action: string) {
  return [action, ticket.boardIssue ?? ticket.title, ticket.id.slice(0, 8)].join(' · ')
}
