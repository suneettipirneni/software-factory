import type { ReviewSnapshot } from '../../shared/github.ts'
import { selectionLimit } from './githubFeedback.ts'

export type Query = import('./githubTarget.ts').GitHubQuery & {
  head?: string
  pull?: number
  checks?: number
}
export type GitHubRead<T> =
  | { phase: 'idle'; version: number }
  | { phase: 'loading'; version: number; query: Query; data?: T }
  | { phase: 'ready'; version: number; query: Query; data: T }
  | { phase: 'failed'; version: number; error: string; data?: T }

type ReadEvent<T> =
  | { type: 'load'; query: Query; keepPrevious?: boolean }
  | { type: 'received'; version: number; data: T }
  | { type: 'failed'; version: number; error: string }
  | { type: 'reset' }

// Only a matching pending read can settle. Resetting the view invalidates its
// request, even if the same repository or PR is immediately selected again.
export function readTransition<T>(state: GitHubRead<T>, event: ReadEvent<T>): GitHubRead<T> {
  switch (event.type) {
    case 'reset':
      return { phase: 'idle', version: state.version + 1 }
    case 'load':
      if (state.phase === 'loading') return state
      return {
        phase: 'loading',
        version: state.version + 1,
        query: event.query,
        data: event.keepPrevious && state.phase !== 'idle' ? state.data : undefined,
      }
    case 'received':
    case 'failed':
      if (state.phase !== 'loading' || state.version !== event.version) return state
      return event.type === 'received'
        ? { phase: 'ready', version: event.version, query: state.query, data: event.data }
        : { phase: 'failed', version: event.version, error: event.error, data: state.data }
  }
}

type Selection = { data: ReviewSnapshot; ids: string[] }
export type ReviewState =
  | { phase: 'idle' }
  | { phase: 'loading'; head?: string }
  | ({ phase: 'ready' | 'verifying' } & Selection)
  | { phase: 'failed'; error: string }
type ReviewEvent =
  | { type: 'load' }
  | { type: 'toggle'; id: string }
  | { type: 'clear' }
  | { type: 'verify' }
  | { type: 'loaded'; request: ReviewState; data: ReviewSnapshot }
  | { type: 'verified'; request: ReviewState }
  | { type: 'failed'; request: ReviewState; error: string }

// Pending state is immutable. Use its identity to reject results for a prior
// load or verification, even if a retry has reached the same phase.
export function reviewTransition(state: ReviewState, event: ReviewEvent): ReviewState {
  switch (event.type) {
    case 'load':
      if (state.phase === 'loading' || state.phase === 'verifying') return state
      return { phase: 'loading', head: state.phase === 'ready' ? state.data.head : undefined }
    case 'loaded':
      return state === event.request && state.phase === 'loading'
        ? { phase: 'ready', data: event.data, ids: [] }
        : state
    case 'failed':
      return state === event.request && (state.phase === 'loading' || state.phase === 'verifying')
        ? { phase: 'failed', error: event.error }
        : state
    case 'toggle': {
      if (state.phase !== 'ready') return state
      const { ids, data } = state
      if (ids.includes(event.id)) return { ...state, ids: ids.filter((id) => id !== event.id) }
      if (
        ids.length >= selectionLimit ||
        !data.threads.some((t) => t.id === event.id && t.comments.length)
      )
        return state
      return { ...state, ids: [...ids, event.id] }
    }
    case 'clear':
      return state.phase === 'ready' ? { ...state, ids: [] } : state
    case 'verify':
      return state.phase === 'ready' && state.ids.length ? { ...state, phase: 'verifying' } : state
    case 'verified':
      return state === event.request && state.phase === 'verifying'
        ? { ...state, phase: 'ready' }
        : state
  }
}
