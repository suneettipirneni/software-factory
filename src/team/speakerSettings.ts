import { runtime, type Runtime } from '../../shared/models.ts'
import type { Plan } from './discussion.ts'

type Adjustments = ReadonlyMap<string, Runtime>
export type Settings =
  | { phase: 'ready'; saved: Adjustments }
  | { phase: 'editing'; saved: Adjustments; id: string; draft: Runtime; unsupported: boolean }
export type SettingsEvent =
  | { type: 'open'; id: string; value: Runtime }
  | { type: 'change'; id: string; patch: Partial<Runtime> }
  | { type: 'support'; id: string; unsupported: boolean }
  | { type: 'cancel' | 'apply' | 'restore'; id: string }
export const initialSettings: Settings = { phase: 'ready', saved: new Map() }

export function settingsTransition(state: Settings, event: SettingsEvent): Settings {
  if (event.type === 'open') {
    if (state.phase !== 'ready') return state
    return {
      phase: 'editing',
      saved: state.saved,
      id: event.id,
      draft: state.saved.get(event.id) ?? event.value,
      unsupported: false,
    }
  }
  if (state.phase !== 'editing' || state.id !== event.id) return state
  switch (event.type) {
    case 'change': {
      const draft = { ...state.draft, ...event.patch }
      if (draft.model === '') draft.model = undefined
      return { ...state, draft }
    }
    case 'support':
      return state.unsupported === event.unsupported
        ? state
        : { ...state, unsupported: event.unsupported }
    case 'cancel':
      return { phase: 'ready', saved: state.saved }
    case 'restore': {
      const saved = new Map(state.saved)
      saved.delete(state.id)
      return { phase: 'ready', saved }
    }
    case 'apply': {
      const result = runtime.safeParse(state.draft)
      if (state.unsupported || !result.success) return state
      return { phase: 'ready', saved: new Map(state.saved).set(state.id, result.data) }
    }
  }
}

// Preserve original profiles and frozen briefs. Pair members reuse their own
// settings on every pass. Skipped members retain their profile defaults.
export function configuredPlan(plan: Plan, settings: Settings): Plan | undefined {
  if (settings.phase !== 'ready') return
  return {
    ...plan,
    speakers: plan.speakers.map((s, i) => {
      const override = (plan.limit === null || i < plan.limit) && settings.saved.get(s.agent.id)
      return override ? { ...s, agent: { ...s.agent, ...override } } : s
    }),
  }
}
