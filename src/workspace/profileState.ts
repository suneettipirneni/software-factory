import { profileDirectory } from '../../shared/codexProfile.ts'
type Status = 'signed-in' | 'signed-out' | 'unknown'
type State =
  | { phase: 'checking' | 'failed'; attempt: number }
  | { phase: Status | 'authorizing' | 'incomplete'; attempt: number; id: string }
type Event =
  | { type: 'login' | 'cancel' }
  | { type: 'refresh' }
  | { type: 'result'; attempt: number; profile: unknown }
export const initialProfile: State = { phase: 'checking', attempt: 1 }
export function profileState(state: State, event: Event): State {
  if (event.type === 'login')
    return state.phase === 'signed-out' || state.phase === 'incomplete'
      ? { ...state, phase: 'authorizing', attempt: state.attempt + 1 }
      : state
  if (event.type === 'cancel')
    return state.phase === 'authorizing' ? { phase: 'checking', attempt: state.attempt + 1 } : state
  if (event.type === 'refresh')
    return state.phase === 'checking' || state.phase === 'authorizing'
      ? state
      : { phase: 'checking', attempt: state.attempt + 1 }
  if (
    event.type !== 'result' ||
    (state.phase !== 'checking' && state.phase !== 'authorizing') ||
    state.attempt !== event.attempt
  )
    return state
  const { phase, id } = (event.profile ?? {}) as { phase?: unknown; id?: unknown }
  if (state.phase === 'authorizing') {
    if (id !== undefined && id !== state.id) return { phase: 'failed', attempt: state.attempt }
    if (phase !== 'signed-in' || id !== state.id) return { ...state, phase: 'incomplete' }
  }
  if (
    (phase !== 'signed-in' && phase !== 'signed-out' && phase !== 'unknown') ||
    typeof id !== 'string' ||
    !profileDirectory(id)
  )
    return { phase: 'failed', attempt: state.attempt }
  return { phase, id, attempt: state.attempt }
}
export function loginCommand(state: State) {
  if ('id' in state && state.phase !== 'authorizing' && state.phase !== 'signed-in') {
    const directory = profileDirectory(state.id)
    if (directory) return 'CODEX_HOME="$HOME/.software-factory/codex/' + directory + '" codex login'
  }
}
