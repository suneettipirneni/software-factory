import type { Checkout, TransferResult } from '../../shared/scopes.ts'

type Destination = { checkout: Checkout; result: TransferResult }
export type Transfer =
  | { phase: 'editing'; error?: string }
  | { phase: 'creating' }
  | ({ phase: 'created'; error?: string } & Destination)
  | ({ phase: 'opening' } & Destination)

type Event =
  | { type: 'submit' | 'open' | 'edit' }
  | ({ type: 'created' } & Destination)
  | { type: 'error'; message: string }

// A switch failure must return to the verified destination, never to a form
// that could create another branch.
export function transferFlow(state: Transfer, event: Event): Transfer {
  switch (event.type) {
    case 'edit':
      return state.phase === 'editing' && state.error ? { phase: 'editing' } : state
    case 'submit':
      return state.phase === 'editing' ? { phase: 'creating' } : state
    case 'created':
      return state.phase === 'creating'
        ? { phase: 'created', checkout: event.checkout, result: event.result }
        : state
    case 'open':
      return state.phase === 'created'
        ? { phase: 'opening', checkout: state.checkout, result: state.result }
        : state
    case 'error':
      if (state.phase === 'creating') return { phase: 'editing', error: event.message }
      if (state.phase === 'opening') return { ...state, phase: 'created', error: event.message }
      return state
  }
}
