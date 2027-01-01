import type { GoalDraft } from '../../shared/goalDrafts.ts'
import { sameGoalInput, type Goal, type GoalInput } from '../../shared/loops.ts'
import { DraftRefreshError } from './draftClient.ts'

export type Launch =
  | { phase: 'editing'; revision?: string }
  | { phase: 'saving'; revision?: string; intent: 'save' | 'start' }
  | { phase: 'submitting' | 'uncertain'; revision: string; input: GoalInput }
  | { phase: 'failed'; revision?: string; message: string }
  | { phase: 'saved' }
  | { phase: 'accepted' }
type Event =
  | { type: 'save'; intent: 'save' | 'start' }
  | { type: 'persisted'; draft: GoalDraft }
  | { type: 'failed'; message: string; cause?: unknown }
  | { type: 'accepted'; goal: Goal }
  | { type: 'disconnected' | 'retry' }

// Launch is possible only after a durable checkpoint. The uncertain state
// keeps the exact payload, including the permission choices and team snapshot.
export function launchTransition(state: Launch, event: Event): Launch {
  if (state.phase === 'accepted' || state.phase === 'saved') return state
  switch (event.type) {
    case 'accepted':
      if (state.phase !== 'submitting' && state.phase !== 'uncertain') return state
      return sameGoalInput(event.goal, state.input) ? { phase: 'accepted' } : state
    case 'save':
      if (state.phase !== 'editing' && state.phase !== 'failed') return state
      return { phase: 'saving', revision: state.revision, intent: event.intent }
    case 'persisted':
      if (state.phase !== 'saving') return state
      return state.intent === 'save'
        ? { phase: 'saved' }
        : { phase: 'submitting', revision: event.draft.revision, input: event.draft.input }
    case 'failed':
      if (state.phase === 'uncertain') return state
      if (event.cause instanceof DraftRefreshError) {
        if (state.phase !== 'saving') return state
        return { phase: 'failed', revision: event.cause.revision, message: event.message }
      }
      return { phase: 'failed', revision: state.revision, message: event.message }
    case 'disconnected':
      return state.phase === 'submitting' ? { ...state, phase: 'uncertain' } : state
    case 'retry':
      return state.phase === 'uncertain' ? { ...state, phase: 'submitting' } : state
  }
}
