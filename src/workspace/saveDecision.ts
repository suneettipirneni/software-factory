import type { recovery } from './storage.ts'

export type Conflicts = ReturnType<typeof recovery.conflicts>
type Request = { phase: 'saving'; operation: 'merge' | 'discard'; conflicts: Conflicts }
type Decision =
  | { phase: 'review' | 'collapsed' | 'reloading' }
  | { phase: 'confirm-discard'; conflicts: Conflicts }
  | Request
  | { phase: 'failed'; message: string }

type Event =
  | { type: 'show' | 'hide' | 'cancel' }
  | { type: 'updated' | 'confirm-discard' | 'merge' | 'discard'; conflicts: Conflicts }
  | { type: 'failed'; request: Request; message: string }
  | { type: 'reloading'; request: Request }

export const canMerge = (conflicts: Conflicts) =>
  conflicts.length > 0 && conflicts.every(({ plan }) => plan.phase === 'mergeable')

export function saveDecision(state: Decision, event: Event): Decision {
  if (state.phase === 'reloading') return state
  if (state.phase === 'saving') {
    if (event.type === 'failed' && event.request === state)
      return { phase: 'failed', message: event.message }
    if (event.type === 'reloading' && event.request === state) return { phase: 'reloading' }
    return state
  }
  if (state.phase === 'collapsed') return event.type === 'show' ? { phase: 'review' } : state
  if (event.type === 'hide') return { phase: 'collapsed' }
  // Consent applies only to the exact collection snapshots shown at confirmation.
  if (state.phase === 'confirm-discard') {
    if (event.type === 'cancel') return { phase: 'review' }
    if (event.type !== 'discard' && event.type !== 'updated') return state
    if (event.conflicts !== state.conflicts)
      return {
        phase: 'failed',
        message: 'Changes arrived. Review the updated list before discarding.',
      }
    return event.type === 'discard'
      ? { phase: 'saving', operation: 'discard', conflicts: state.conflicts }
      : state
  }
  if (event.type === 'confirm-discard' && event.conflicts.length)
    return { phase: 'confirm-discard', conflicts: event.conflicts }
  if (event.type === 'merge' && canMerge(event.conflicts))
    return { phase: 'saving', operation: 'merge', conflicts: event.conflicts }
  return state
}
