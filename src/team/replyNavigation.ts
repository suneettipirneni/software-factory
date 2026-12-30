import type { Location } from './feed'

type Visit = { repo: string; location: Location }
export type ReplyNavigation =
  | { phase: 'idle' }
  | (Visit & { phase: 'opening' | 'reading' | 'returning'; source: string; top?: number })

type Event =
  | (Visit & { type: 'open'; source: string; top?: number; overview?: boolean })
  | (Visit & { type: 'back' })
  | { type: 'arrive'; repo: string; location?: Location }

// Each visit has its own location object. Even reopening the same thread
// through another entry point must not reuse its previous focus request.
export function replyNavigation(state: ReplyNavigation, event: Event): ReplyNavigation {
  const { type, repo, location } = event
  if (type === 'open' && location.parent) {
    const switching =
      event.overview &&
      state.phase === 'reading' &&
      state.repo === repo &&
      state.location.channel === location.channel
    const top = switching ? (state.top ?? event.top) : event.top
    return { phase: 'opening', repo, location, source: event.source, top }
  }
  if (state.phase === 'idle' || state.repo !== repo) return { phase: 'idle' }
  if (
    type === 'back' &&
    state.phase === 'reading' &&
    location.channel === state.location.channel &&
    !location.parent &&
    location.focus === state.source
  )
    return { ...state, phase: 'returning', location }
  if (type === 'arrive' && location === state.location && state.phase !== 'returning')
    return { ...state, phase: 'reading' }
  return { phase: 'idle' }
}
