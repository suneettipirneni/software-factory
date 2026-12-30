import type { Update } from './feed.ts'

export type Answer = { question: Update; answer: Update; profile: string }

// Only completed, journal-verified turns participate. A second speaker may
// be replying to another agent, so walk back to the operator's question.
export function recentAnswers(
  repo: string,
  channel: string,
  parents: ReadonlyMap<Update, Update>,
  recipients: ReadonlyMap<string, string>,
): Answer[] {
  if (channel.startsWith('@')) return []
  const result: Answer[] = []
  for (const [answer, previous] of parents) {
    const profile = recipients.get(answer.id)
    if (!profile || answer.repo !== repo || answer.channel !== channel || !answer.parent) continue
    let question: Update | undefined = previous
    for (let i = 0; question && i < 10; i++) {
      if (
        question.repo !== repo ||
        question.channel !== channel ||
        (question.parent ?? question.id) !== answer.parent
      )
        break
      const prior = parents.get(question)
      if (!prior) {
        if (question.author === 'You') result.push({ question, answer, profile })
        break
      }
      question = prior
    }
  }
  return result.sort((a, b) => b.answer.created - a.answer.created).slice(0, 30)
}

export type AnswerPicker =
  | { phase: 'closed' }
  | { phase: 'choosing' | 'stale'; rows: Answer[] }
  | { phase: 'opening'; selected: Answer }

type Event =
  | { type: 'open'; rows: Answer[] }
  | { type: 'dismiss' }
  | { type: 'choose'; row: Answer; current: Answer[] }

function samePost(a: Update, b: Update) {
  return (
    a.repo === b.repo &&
    a.channel === b.channel &&
    a.id === b.id &&
    a.parent === b.parent &&
    a.created === b.created &&
    a.task === b.task &&
    a.author === b.author &&
    a.body === b.body
  )
}

// Keep the order under the pointer stable when another answer arrives.
export function answerPicker(state: AnswerPicker, event: Event): AnswerPicker {
  if (event.type === 'dismiss') return { phase: 'closed' }
  if (event.type === 'open')
    return state.phase === 'closed' && event.rows.length
      ? { phase: 'choosing', rows: event.rows }
      : state
  if (state.phase !== 'choosing' || !state.rows.includes(event.row)) return state
  const { question, answer, profile } = event.row
  const matches = event.current.filter(
    (r) => r.profile === profile && samePost(question, r.question) && samePost(answer, r.answer),
  )
  return matches.length === 1
    ? { phase: 'opening', selected: matches[0] }
    : { phase: 'stale', rows: state.rows }
}

// cmdk's default search also scores the item value, which here includes
// internal job IDs. Match only the visible conversation, keeping recency order.
export function answerFilter(_id: string, search: string, keywords: string[] = []) {
  const text = keywords.join(' ').toLowerCase()
  return search
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
    ? 1
    : 0
}
