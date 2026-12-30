import type { Discussion } from './discussion.ts'
import type { Answer } from './answerPicker.ts'
import { quoteReply, matchesQuote } from './threadAsk.ts'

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

export function followUp(state: Continuation, key: string, draft: string, latest?: Answer) {
  if (
    state.phase !== 'linked' ||
    state.key !== key ||
    !latest ||
    latest.profile !== state.profile ||
    !matchesQuote(latest.answer, state.quote)
  )
    return
  if (continues(draft)) return state.quote
}

export function continues(draft: string) {
  return /^(?:and|but|then|why|how so|what (?:about|if|else)|how about|can you (?:expand|explain|elaborate)|could you (?:expand|explain|elaborate)|tell me more|go on|yes|no|thanks|that|it|so)\b/i.test(
    draft.trimStart(),
  )
}
