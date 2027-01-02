import type { TeamPost, QuotedReply } from '../../shared/contracts.ts'
import { threadBrief, type ThreadBrief } from '../../shared/discussionCheckpoint.ts'
import { validChannel } from '../../shared/branchDiscussion.ts'

export function quoteReply(p: TeamPost): QuotedReply {
  return {
    id: p.id,
    author: p.author,
    created: p.created,
    body: p.body.slice(0, 1800).replace(/[\uD800-\uDBFF]$/, ''),
  }
}

export function matchesQuote(p: TeamPost, quote: QuotedReply) {
  return (
    p.id === quote.id &&
    p.author === quote.author &&
    p.created === quote.created &&
    quoteReply(p).body === quote.body
  )
}

export type ThreadContext =
  { phase: 'unavailable'; reason: string } | { phase: 'ready'; brief: ThreadBrief; omitted: number }

// A session or delivery can be the thread root even though it is projected
// from live work. Freeze just the visible text, never the session transcript.
export function threadContext(
  repo: string,
  channel: string,
  parent: string,
  posts: TeamPost[],
  quote?: QuotedReply,
  parents?: ReadonlyMap<TeamPost, TeamPost>,
): ThreadContext {
  const unavailable = {
    phase: 'unavailable',
    reason: 'This thread is missing or ambiguous. Reopen it before asking.',
  } as const
  if (!validChannel.test(channel)) return unavailable
  const seen = new Set<string>()
  const rows = posts.filter(
    (p) => p.repo === repo && p.channel === channel && (p.id === parent || p.parent === parent),
  )
  for (const p of rows) {
    if (!p.id || seen.has(p.id)) return unavailable
    seen.add(p.id)
    if (p.discussion)
      return { phase: 'unavailable', reason: 'Finish or dismiss the current discussion first.' }
  }
  const root = rows.find((p) => p.id === parent)
  if (!root || root.parent !== undefined) return unavailable
  const replies = rows.filter(
    (p) =>
      (!p.localOnly || quote?.id === p.id) &&
      p.parent === parent &&
      !p.assignment &&
      p.author !== 'Factory' &&
      p.body.trim(),
  )
  const selected = quote ? replies.filter((p) => matchesQuote(p, quote)) : replies.slice(-6)
  if (quote && selected.length !== 1)
    return {
      phase: 'unavailable',
      reason: 'The selected reply changed. Clear the quote or select it again.',
    }
  // Keep the question behind a short answer (e.g. “yes”) without
  // including newer conversations that happened to land in this thread.
  if (quote) {
    // Every curated question limits the history that later automatic
    // replies can inherit, including through a quoted agent answer.
    const selections: string[][] = []
    while (selected.length < 6) {
      const current = selected[0]
      const previous =
        parents?.get(current) ??
        (current.quoted && replies.find((p) => matchesQuote(p, current.quoted!)))
      if (!previous || !replies.includes(previous) || selected.includes(previous)) break
      if (current.contextIds) selections.push(current.contextIds)
      if (selections.some((ids) => !ids.includes(previous.id))) break
      selected.unshift(previous)
    }
  }
  const messages = [root, ...selected].map((p) => {
    const body = p.body.slice(0, 1800).replace(/[\uD800-\uDBFF]$/, '')
    return { id: p.id, author: p.author, body, clipped: p.body.length > body.length }
  })
  const result = threadBrief.safeParse({
    repo,
    channel,
    parent,
    messages,
    ...(quote ? { focus: quote.id } : {}),
  })
  if (!result.success) return unavailable
  return { phase: 'ready', brief: result.data, omitted: replies.length - selected.length }
}

export function threadHistory(brief: ThreadBrief) {
  return brief.messages
    .map(({ id, author, body, clipped }) =>
      JSON.stringify({
        author,
        body,
        ...(brief.focus === id ? { replyTarget: true } : {}),
        ...(clipped ? { clipped } : {}),
      }),
    )
    .join('\n')
}

// A discussion can be restarted on the same root. Only the previous
// assignment's unique attempt authorizes delivery to this specific speaker.
export function threadRelay(
  question: TeamPost,
  posts: TeamPost[],
  attempt: string | undefined,
  recipient: string,
) {
  if (!attempt) return ''
  return posts
    .filter(
      (p) =>
        p.repo === question.repo &&
        p.channel === question.channel &&
        p.parent === (question.parent ?? question.id) &&
        p.author === 'You' &&
        p.guideFor === question.id &&
        p.guideAttempt === attempt &&
        p.guideRecipient === recipient,
    )
    .map((p) => 'Operator guidance for this turn: ' + p.body)
    .join('\n\n')
}

type Selection =
  { phase: 'automatic' } | { phase: 'chosen'; brief: ThreadBrief; excluded: string[] }
type Event =
  | { type: 'preview' | 'refresh'; brief: ThreadBrief }
  | { type: 'toggle'; brief: ThreadBrief; id: string }
export function selection(state: Selection, event: Event): Selection {
  if (event.type === 'refresh' || state.phase === 'automatic')
    return { phase: 'chosen', brief: event.brief, excluded: [] }
  if (
    event.type !== 'toggle' ||
    event.id === event.brief.focus ||
    JSON.stringify(event.brief) !== JSON.stringify(state.brief) ||
    !state.brief.messages.slice(1).some((m) => m.id === event.id)
  )
    return state
  const excluded = state.excluded.includes(event.id)
    ? state.excluded.filter((id) => id !== event.id)
    : [...state.excluded, event.id]
  return { ...state, excluded }
}
