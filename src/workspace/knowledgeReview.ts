import type { Finding } from './knowledgeHealth.ts'

type Draft = { review: Finding; draft: string; confirmed: boolean }
export type RevisionState = Draft &
  (
    | { stage: 'comparing' }
    | { stage: 'checking'; attempt: number }
    | { stage: 'failed'; message: string }
  )
type Action =
  | { type: 'swap' }
  | { type: 'edit'; body: string }
  | { type: 'confirm'; value: boolean }
  | { type: 'check'; attempt: number }
  | { type: 'fail'; attempt: number; message: string }

export function compare(review: Finding): RevisionState {
  return { stage: 'comparing', review, draft: review.target.body, confirmed: false }
}

export function canSubmit(state: RevisionState) {
  return (
    state.stage !== 'checking' &&
    state.draft.trim().length > 0 &&
    state.draft !== state.review.target.body &&
    (!!state.review.target.repo || state.confirmed)
  )
}

// On success the caller returns to the list. An error retains the draft so
// the operator can retry or copy it out before reloading an outdated library.
export function revise(state: RevisionState, action: Action): RevisionState {
  const { review, draft, confirmed } = state
  const { target, source } = review
  if (state.stage === 'checking') {
    if (action.type !== 'fail' || action.attempt !== state.attempt) return state
    return { stage: 'failed', message: action.message, review, draft, confirmed }
  }
  switch (action.type) {
    case 'fail':
      return state
    case 'check':
      return canSubmit(state)
        ? { stage: 'checking', attempt: action.attempt, review, draft, confirmed }
        : state
    case 'edit':
      return { stage: 'comparing', review, draft: action.body, confirmed }
    case 'confirm':
      return { stage: 'comparing', review, draft, confirmed: action.value }
    case 'swap':
      if (!source || target.repo !== source.repo || draft !== target.body) return state
      return compare({ ...review, target: source, source: target })
  }
}
