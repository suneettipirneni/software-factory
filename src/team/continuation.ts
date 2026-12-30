import type { Discussion } from './discussion.ts'
import type { Answer } from './answerPicker.ts'
import { quoteReply, matchesQuote } from './threadAsk.ts'
import type { TeamDraft } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'

type Continuation =
  | { phase: 'fresh' }
  | {
      phase: 'waiting'
      key: string
      profile: string
      attempt: string
      parent?: string
      question: ReturnType<typeof quoteReply>
    }
  | { phase: 'linked'; key: string; profile: string; quote: ReturnType<typeof quoteReply> }

type Event =
  | { type: 'begin'; key: string; latest?: Answer; now: number; live?: Discussion }
  | { type: 'clear' }

// Freeze the candidate on the first keystroke. A late answer cannot take
// over an existing draft, even if it's from the same speaker.
export function continuation(state: Continuation, event: Event): Continuation {
  if (event.type === 'clear') return state.phase === 'fresh' ? state : { phase: 'fresh' }
  const live = event.live
  if (
    live?.attempt &&
    live.askedIn === live.root.channel &&
    live.limit === 1 &&
    (!live.root.parent || live.thread?.focus || live.after) &&
    !live.canceled
  )
    return {
      phase: 'waiting',
      key: event.key,
      profile: live.speakers[0].agent.id,
      attempt: live.attempt,
      parent: live.root.parent,
      question: quoteReply(live.root),
    }
  const row = event.latest
  if (!row || event.now < row.answer.created || event.now - row.answer.created > 600000)
    return { phase: 'fresh' }
  return { phase: 'linked', key: event.key, profile: row.profile, quote: quoteReply(row.answer) }
}

export function continues(draft: string) {
  return /^(?:and|but|then|why|how so|what (?:about|if|else)|how about|can you (?:expand|explain|elaborate)|could you (?:expand|explain|elaborate)|tell me more|go on|yes|no|thanks|that|it|so)\b/i.test(
    draft.trimStart(),
  )
}

type Saved = NonNullable<TeamDraft['continuation']>
export function captureContinuation(event: Extract<Event, { type: 'begin' }>): Saved | undefined {
  const state = continuation({ phase: 'fresh' }, event)
  if (state.phase === 'fresh') return
  const { key: _, ...saved } = state
  if (saved.phase === 'waiting') return saved
  if (event.latest?.answer.parent) return { ...saved, parent: event.latest.answer.parent }
}

type Restored =
  | { phase: 'fresh' }
  | { phase: 'waiting'; target: Extract<Saved, { phase: 'waiting' }> }
  | { phase: 'linked'; answer: Update }
  | { phase: 'unavailable'; quote: ReturnType<typeof quoteReply> }

// Drafts are addressed to a verified exchange, never to whichever message
// happens to be last after a reload. A waiting draft needs the exact attempt.
export function restoreContinuation(
  draft: TeamDraft | undefined,
  live: Discussion | undefined,
  tasks: Task[],
  parents: ReadonlyMap<Update, Update>,
  recipients: ReadonlyMap<string, string>,
): Restored {
  const saved = draft?.continuation
  if (!draft || !saved || draft.parent || !continues(draft.body)) return { phase: 'fresh' }
  const unavailable = {
    phase: 'unavailable',
    quote: saved.phase === 'waiting' ? saved.question : saved.quote,
  } as const
  if (saved.phase === 'waiting' && live?.attempt === saved.attempt) {
    if (
      !live.canceled &&
      live.limit === 1 &&
      live.root.repo === draft.repo &&
      live.root.channel === draft.channel &&
      live.root.parent === saved.parent &&
      matchesQuote(live.root, saved.question) &&
      live.speakers[0]?.agent.id === saved.profile
    )
      return { phase: 'waiting', target: saved }
    return unavailable
  }
  const attempts =
    saved.phase === 'waiting'
      ? tasks.filter((t) => t.repo === draft.repo && t.handoff?.attempt === saved.attempt)
      : []
  if (saved.phase === 'waiting' && (attempts.length !== 1 || attempts[0].handoff?.limit !== 1))
    return unavailable
  for (const [answer, question] of parents) {
    if (
      answer.repo !== draft.repo ||
      answer.channel !== draft.channel ||
      recipients.get(answer.id) !== saved.profile
    )
      continue
    if (saved.phase === 'waiting') {
      if (
        answer.task === attempts[0].id &&
        question.parent === saved.parent &&
        matchesQuote(question, saved.question)
      )
        return { phase: 'linked', answer }
    } else if (answer.parent === saved.parent && matchesQuote(answer, saved.quote))
      return { phase: 'linked', answer }
  }
  return unavailable
}
