// The editor persists by thread. A recovered body has no proof of which
// assignment (or which question on that assignment) it was written for.
export type DirectionDraft = { phase: 'restored' | 'bound' | 'changed'; target: string }

type Event =
  { type: 'observe'; target: string; empty: boolean } | { type: 'confirm'; target: string }

export function directionDraft(state: DirectionDraft, event: Event): DirectionDraft {
  if (event.type === 'confirm') {
    if (event.target !== state.target || state.phase === 'bound') return state
    return { phase: 'bound', target: state.target }
  }
  if (state.target !== event.target)
    return { phase: event.empty ? 'bound' : 'changed', target: event.target }
  if (event.empty && state.phase !== 'bound') return { phase: 'bound', target: event.target }
  return state
}
