import type { Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { ComparisonLink } from './comparisonThreads.ts'
import type { Update } from './feed.ts'
import type { TeamPost } from '../../shared/contracts.ts'

export type ActivityFilter = { ticket: string; agent: string; details: boolean }
export type WorkMessage = Update & { activity: WorkUpdate; ticket: Ticket; original?: WorkUpdate }

// Derive links from the ticket on every read. A trimmed, stale or ambiguous
// target cannot transfer its conversation to another message.
export function workConversation(log: WorkUpdate[]) {
  const index = new Map<number, WorkUpdate | null>()
  for (const row of log) index.set(row.seq, index.has(row.seq) ? null : row)
  const originals = new Map<WorkUpdate, WorkUpdate>()
  const reactions = new Map<WorkUpdate, NonNullable<Update['reactions']>>()
  const targets = new Set<WorkUpdate>()
  const responded = new Set<string>()
  const rows = log.filter((row) => {
    if (index.get(row.seq) !== row) return false
    if (row.kind !== 'reaction' && row.kind !== 'reply' && row.kind !== 'social') return true
    const original = row.replyTo !== undefined && index.get(row.replyTo)
    if (
      !original ||
      original.replyTo !== undefined ||
      (original.kind !== 'finding' && original.kind !== 'handoff') ||
      original.seq >= row.seq ||
      original.agent === row.agent
    )
      return false
    const key = JSON.stringify([original.seq, row.agent, row.kind])
    if (responded.has(key)) return false
    responded.add(key)
    targets.add(original)
    if (row.kind !== 'reaction') {
      originals.set(row, original)
      return true
    }
    const list = reactions.get(original) ?? []
    list.push({ agent: row.agent, author: row.name, body: row.text })
    reactions.set(original, list)
    return false
  })
  return { rows, originals, reactions, targets }
}

// Merge only for presentation. A progress event can't become a proposal,
// reply target, saved post or part of the next prompt.
export function workMessages(
  ticket: Ticket,
  source: TeamPost,
  filter?: ActivityFilter,
): WorkMessage[] {
  const { rows, originals, reactions, targets } = workConversation(ticket.worklog ?? [])
  const current = filter?.ticket === ticket.id ? filter : undefined
  const selected =
    current?.agent && rows.some((row) => row.agent === current.agent) ? current.agent : ''
  const latest = new Map(rows.filter((row) => row.kind !== 'social').map((row) => [row.agent, row]))
  const working = ticket.phase === 'researching' || ticket.phase === 'building'
  const recent = new Map<string, string>()
  return rows.flatMap((row) => {
    if (selected && row.agent !== selected) return []
    if (!current?.details) {
      if (row.kind === 'finding') {
        const key = row.stage + '/' + row.agent
        if (recent.get(key) === row.text && !targets.has(row)) return []
        recent.set(key, row.text)
      } else if (
        !['handoff', 'retry', 'blocked', 'reply', 'social'].includes(row.kind) &&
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
        original: originals.get(row),
        reactions: reactions.get(row),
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
    if (ticket?.boardIssue && (ticket.phase === 'building' || ticket.phase === 'researching'))
      return Math.min(row.created, (ticket.worklog?.[0]?.at ?? row.created) - 1)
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
