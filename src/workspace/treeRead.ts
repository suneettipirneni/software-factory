// Every load gets its own identity, including a second preview of the same file.
type Loading = { phase: 'loading' }
export type TreeRead<T> =
  | { phase: 'private' }
  | Loading
  | { phase: 'ready'; data: T }
  | { phase: 'failed'; message: string }

type Event<T> =
  | { type: 'preview' | 'hide' | 'retry' | 'refresh' }
  | { type: 'loaded'; request: Loading; data: T }
  | { type: 'failed'; request: Loading; message: string }

export function treeRead<T>(state: TreeRead<T>, event: Event<T>): TreeRead<T> {
  switch (event.type) {
    case 'preview':
      return state.phase === 'private' ? { phase: 'loading' } : state
    case 'hide':
      return { phase: 'private' }
    case 'retry':
      return state.phase === 'failed' ? { phase: 'loading' } : state
    case 'refresh':
      return state.phase === 'ready' || state.phase === 'failed' ? { phase: 'loading' } : state
    case 'loaded':
    case 'failed':
      if (state.phase !== 'loading' || event.request !== state) return state
      return event.type === 'loaded'
        ? { phase: 'ready', data: event.data }
        : { phase: 'failed', message: event.message }
  }
}
