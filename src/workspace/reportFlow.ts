import type { Report } from './packages.ts'
import { handoffLimit } from './deliverySummary.ts'

export const reportModes = ['Write', 'Preview', 'Queue', 'Combine'] as const
type Mode = (typeof reportModes)[number]
type ReportFlow = {
  draft: Report
  mode: Mode
} & (
  | { phase: 'open' }
  | { phase: 'reading'; request: string }
  | { phase: 'read-error'; message: string }
  | { phase: 'confirm'; next: Report }
  | { phase: 'packages' }
)

type Action =
  | { type: 'tab'; mode: string }
  | { type: 'edit'; draft: Report }
  | { type: 'open'; next: Report; dirty: boolean }
  | { type: 'read'; request: string }
  | { type: 'failed'; request: string; message: string }
  | { type: 'imported'; request: string; next: Report; dirty: boolean }
  | { type: 'switch' | 'cancel' | 'queued' }
  | { type: 'saved' | 'packages'; draft: Report }

function opened(draft: Report): ReportFlow {
  return { phase: 'open', draft, mode: draft.body ? 'Preview' : 'Write' }
}

export function reportFlow(state: ReportFlow, action: Action): ReportFlow {
  const { draft, mode } = state
  if (action.type === 'cancel') return { phase: 'open', draft, mode }
  if (state.phase === 'confirm') return action.type === 'switch' ? opened(state.next) : state
  if (state.phase === 'packages')
    return action.type === 'queued' ? { phase: 'open', draft, mode: 'Queue' } : state

  // Editing, switching or starting another read abandons the old import.
  // A late file result may never replace changes made while it was loading.
  switch (action.type) {
    case 'read':
      return { phase: 'reading', draft, mode, request: action.request }
    case 'failed':
      if (state.phase !== 'reading' || state.request !== action.request) return state
      return { phase: 'read-error', draft, mode, message: action.message }
    case 'open':
    case 'imported':
      if (
        action.type === 'imported' &&
        (state.phase !== 'reading' || state.request !== action.request)
      )
        return state
      if (action.next.repo !== draft.repo) return state
      return action.dirty
        ? { phase: 'confirm', draft, mode, next: action.next }
        : opened(action.next)
    case 'tab':
      if (!reportModes.some((name) => name === action.mode)) return state
      return { phase: 'open', draft, mode: action.mode as Mode }
    case 'edit':
    case 'saved':
    case 'packages':
      if (action.draft.id !== draft.id || action.draft.repo !== draft.repo) return state
      if (action.type === 'edit') return { phase: 'open', draft: action.draft, mode: 'Write' }
      if (!action.draft.body.trim() || !action.draft.title.trim()) return state
      return { phase: action.type === 'packages' ? 'packages' : 'open', draft: action.draft, mode }
    default:
      return state
  }
}

type Handoff =
  | { phase: 'empty' | 'generated'; text: string }
  | { phase: 'edited' | 'stale'; text: string; original: string }

export function handoffState(
  generated: string,
  draft?: { original: string; text: string },
): Handoff {
  if (!draft || draft.text === draft.original)
    return { phase: generated ? 'generated' : 'empty', text: generated }
  return { phase: draft.original === generated ? 'edited' : 'stale', ...draft }
}

export function canExport(handoff: Handoff) {
  return (
    (handoff.phase === 'edited' || handoff.phase === 'generated') &&
    !!handoff.text.trim() &&
    handoff.text.length <= handoffLimit
  )
}
