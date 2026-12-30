type Status = 'signed-in' | 'signed-out' | 'unknown'
type State =
  { phase: 'checking' | 'failed'; attempt: number } | { phase: Status; attempt: number; id: string }
type Event = { type: 'refresh' } | { type: 'result'; attempt: number; profile: unknown }
export const initialProfile: State = { phase: 'checking', attempt: 1 }
export function profileState(state: State, event: Event): State {
  if (event.type === 'refresh')
    return state.phase === 'checking' ? state : { phase: 'checking', attempt: state.attempt + 1 }
  if (state.phase !== 'checking' || state.attempt !== event.attempt) return state
  const { phase, id } = (event.profile ?? {}) as { phase?: unknown; id?: unknown }
  if (
    (phase !== 'signed-in' && phase !== 'signed-out' && phase !== 'unknown') ||
    typeof id !== 'string' ||
    !/^([0-9a-f]{24})$/.test(id)
  )
    return { phase: 'failed', attempt: state.attempt }
  return { phase, id, attempt: state.attempt }
}
export function loginCommand(state: State) {
  if ('id' in state)
    return 'CODEX_HOME="$HOME/.software-factory/codex/' + state.id + '" codex login'
}
