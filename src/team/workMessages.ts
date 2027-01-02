import { issueSteps, type Step } from './traceSteps.ts'
import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import type { Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { ComparisonLink } from './comparisonThreads.ts'
import type { Update } from './feed.ts'
import type { TeamPost } from '../../shared/contracts.ts'

export function workPhase({ phase, turn }: Pick<Ticket, 'phase' | 'turn'>) {
  const fallback = phase === 'researching' ? 'Research' : 'Build'
  if (!turn) return fallback
  if (turn.kind === 'building' && turn.rechecking) return 'Verifying submission'
  const stage = {
    baseline: 'Checking the project',
    building: fallback,
    review: 'Independent review',
    acceptance: 'QA',
    browser: 'Browser testing',
    adversary: 'Product review',
  }[turn.kind]
  if (!turn.correction) return stage
  const correction = 'Correction ' + turn.correction
  return turn.kind === 'review' ? correction + ' · Review' : correction
}

export type ActivityFilter = { ticket: string; agent: string; details: boolean }
export type WorkMessage = Update & {
  activity: WorkUpdate
  trace?: Step[]
  ticket: Ticket
  original?: WorkUpdate
}

// Derive links from the ticket on every read. A trimmed, stale or ambiguous
// target cannot transfer its conversation to another message.
export function workConversation(log: WorkUpdate[]) {
  const { unique: index, parents } = issueExchanges(log)
  const originals = new Map<WorkUpdate, WorkUpdate>()
  const reactions = new Map<WorkUpdate, NonNullable<Update['reactions']>>()
  const targets = new Set<WorkUpdate>()
  const rows = log.filter((row) => {
    if (index.get(row.seq) !== row) return false
    if (row.kind !== 'reaction' && row.kind !== 'reply' && row.kind !== 'social') return true
    const original = parents.get(row)
    if (!original) return false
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

export function workMessageId(ticket: Ticket, seq: number) {
  return 'work-' + ticket.id + '-' + seq
}

// Merge only for presentation. A progress event can't become a proposal,
// reply target, saved post or part of the next prompt.
export function workMessages(
  ticket: Ticket,
  source: TeamPost,
  filter?: ActivityFilter,
  focus?: string,
): WorkMessage[] {
  const { rows, originals, reactions, targets } = workConversation(ticket.worklog ?? [])
  const current = filter?.ticket === ticket.id ? filter : undefined
  const selected =
    current?.agent && rows.some((row) => row.agent === current.agent) ? current.agent : ''
  const traces = current?.details ? undefined : issueSteps(rows)
  const latest = new Map(rows.filter((row) => row.kind !== 'social').map((row) => [row.agent, row]))
  const working = ticket.phase === 'researching' || ticket.phase === 'building'
  const recent = new Map<string, string>()
  const messages: WorkMessage[] = rows.flatMap((row) => {
    // Jumping from a quote or a bookmark reveals just that message. Keep
    // unrelated commands collapsed and preserve the teammate being followed.
    const id = workMessageId(ticket, row.seq)
    if (id !== focus && selected && row.agent !== selected) return []
    if (id !== focus && !current?.details) {
      if (row.kind === 'finding') {
        const key = row.stage + '/' + row.agent
        if (recent.get(key) === row.text && !targets.has(row)) return []
        recent.set(key, row.text)
      } else if (
        !['handoff', 'retry', 'blocked', 'reply', 'social'].includes(row.kind) &&
        !((row.kind === 'passed' || row.kind === 'failed') && traces?.has(row)) &&
        !(working && ticket.turn?.agents.includes(row.agent) && latest.get(row.agent) === row)
      )
        return []
    }
    return [
      {
        id,
        author: row.name,
        created: row.at,
        body: row.text,
        parent: source.parent,
        channel: source.channel,
        repo: source.repo,
        activity: row,
        trace: traces?.get(row),
        original: originals.get(row),
        reactions: reactions.get(row),
        ticket,
      },
    ]
  })
  // Ephemeral visual traces never enter the work journal or reply graph.
  const groups = new Map<number, WorkUpdate>()
  for (const screen of ticket.screens ?? []) {
    const row = screen.viewed
    if (row && (!selected || row.agent === selected)) groups.set(row.seq, row)
  }
  for (const row of groups.values())
    messages.push({
      id: workMessageId(ticket, row.seq),
      author: row.name,
      created: row.at,
      body: row.text,
      parent: source.parent,
      channel: source.channel,
      repo: source.repo,
      activity: row,
      ticket,
    })
  return groups.size ? messages.sort((a, b) => a.created - b.created) : messages
}

export function channelTimeline(
  rows: Update[],
  index: Map<TeamPost, ComparisonLink[]>,
  filter?: ActivityFilter | 'search',
  focus?: string,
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
        focus,
      )
      activity.push(...events)
    }
  }
  if (!activity.length) return rows
  // Put issue sign-off after the evidence that informed it.
  const time = (row: Update) => {
    const ticket = index.get(row)?.[0]?.ticket
    const inRoom = ticket && (ticket.boardIssue || row.id === 'issue-session-' + ticket.id)
    if (inRoom && (ticket.phase === 'building' || ticket.phase === 'researching'))
      return Math.min(row.created, (ticket.worklog?.[0]?.at ?? row.created) - 1)
    return inRoom && ticket.phase !== 'researching' && ticket.phase !== 'building'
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
