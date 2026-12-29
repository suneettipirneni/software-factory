import type { ScopeList } from '../../shared/scopes.ts'

type ListState = { list?: ScopeList; error?: string }
export type CheckoutFlow = ListState &
  (
    | { phase: 'loading' | 'browse' }
    | { phase: 'branch' | 'creating'; list: ScopeList }
    | { phase: 'switching'; list: ScopeList; target: string }
  )
type Action =
  | { type: 'refresh' | 'branch' | 'cancel' | 'create' }
  | { type: 'loaded' | 'created'; list: ScopeList }
  | { type: 'switch'; target: string }
  | { type: 'failure'; message: string }

// A successful create is durable even if opening the new checkout fails.
// Keep it in the list for a retry without creating the branch a second time.
export function checkoutFlow(state: CheckoutFlow, event: Action): CheckoutFlow {
  const { phase, list } = state
  switch (event.type) {
    case 'refresh':
      return phase === 'browse' || phase === 'branch' ? { phase: 'loading', list } : state
    case 'loaded':
      return phase === 'loading' ? { phase: 'browse', list: event.list } : state
    case 'branch':
      return phase === 'browse' && list?.choices.some((c) => c.id === list.selected && c.head)
        ? { phase: 'branch', list }
        : state
    case 'cancel':
      return phase === 'branch' ? { phase: 'browse', list } : state
    case 'create':
      return phase === 'branch' ? { phase: 'creating', list: state.list } : state
    case 'created':
      return phase === 'creating'
        ? {
            phase: 'switching',
            list: { ...event.list, selected: state.list.selected },
            target: event.list.selected,
          }
        : state
    case 'switch':
      return phase === 'browse' &&
        list?.choices.some((c) => c.id === event.target && c.id !== list.selected)
        ? { phase: 'switching', list, target: event.target }
        : state
    case 'failure': {
      if (phase === 'creating') return { phase: 'branch', list: state.list, error: event.message }
      if (phase === 'switching' || phase === 'loading')
        return { phase: 'browse', list, error: event.message }
      return state
    }
  }
}
