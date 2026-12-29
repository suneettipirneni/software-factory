import type { SearchOptions, SearchResult } from '../../shared/codebase.ts'
type State = { options: SearchOptions } & (
  | { phase: 'editing' }
  | { phase: 'searching' }
  | { phase: 'results'; result: SearchResult }
  | { phase: 'failed'; message: string }
)
export const initialSearch: State = {
  phase: 'editing',
  options: { text: '', path: '', matchCase: false },
}
type Event =
  | { type: 'edit'; change: Partial<SearchOptions> }
  | { type: 'submit' | 'cancel' }
  | { type: 'received'; request: State; result: SearchResult }
  | { type: 'failed'; request: State; message: string }
export function searchFlow(state: State, event: Event): State {
  const { options } = state
  switch (event.type) {
    case 'edit':
      return { phase: 'editing', options: { ...options, ...event.change } }
    case 'submit':
      return state.phase === 'searching' || !options.text.trim()
        ? state
        : { phase: 'searching', options }
    case 'cancel':
      return state.phase === 'searching' ? { phase: 'editing', options } : state
    case 'received':
    case 'failed':
      if (state !== event.request || state.phase !== 'searching') return state
      return event.type === 'received'
        ? { phase: 'results', options, result: event.result }
        : { phase: 'failed', options, message: event.message }
  }
}

export type SourceLoad<T> =
  { phase: 'loading' } | { phase: 'ready'; data: T } | { phase: 'failed'; message: string }
type SourceEvent<T> =
  | { type: 'refresh' }
  | { type: 'loaded'; request: SourceLoad<T>; data: T }
  | { type: 'failed'; request: SourceLoad<T>; message: string }
export function sourceFlow<T>(state: SourceLoad<T>, event: SourceEvent<T>): SourceLoad<T> {
  if (event.type === 'refresh') return state.phase === 'loading' ? state : { phase: 'loading' }
  if (state.phase !== 'loading' || event.request !== state) return state
  return event.type === 'loaded'
    ? { phase: 'ready', data: event.data }
    : { phase: 'failed', message: event.message }
}
