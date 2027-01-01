import { hasActiveWork } from '../../shared/production/contracts.ts'
export { hasActiveWork }
import { sharedPatch } from '../../shared/production/candidates.ts'
import type {
  ProductionAction,
  ProductionState,
  Ticket,
} from '../../shared/production/contracts.ts'

export type Screen =
  'Work' | 'ProjectMemory' | 'GlobalMemory' | 'Skills' | 'Landing' | 'Trials' | 'Experiment'
export type Desk = {
  phase: 'idle' | 'loading' | 'ready' | 'writing' | 'refreshing' | 'reconnecting' | 'error'
  missedReads?: number
  token: number
  screen: Screen
  trialId?: string
  memoryId?: string
  project?: string
  data?: ProductionState
  error?: string
}

type Event =
  | { type: 'checkout'; project?: string }
  | { type: 'visit'; screen: Screen; trialId?: string; memoryId?: string }
  | { type: 'request'; token: number; read: boolean; background?: boolean }
  | { type: 'success'; token: number; data: ProductionState; screen?: Screen }
  | { type: 'failure'; token: number; error: string; refreshed?: ProductionState }

export function deskTransition(state: Desk, event: Event): Desk {
  switch (event.type) {
    case 'checkout':
      return state.project === event.project
        ? state
        : { project: event.project, phase: 'idle', token: state.token, screen: 'Work' }
    case 'visit':
      if (!state.data || state.phase === 'writing') return state
      return {
        ...state,
        screen: event.screen,
        memoryId:
          event.screen === 'ProjectMemory' || event.screen === 'GlobalMemory'
            ? event.memoryId
            : undefined,
        trialId: event.screen === 'Trials' ? event.trialId : undefined,
      }
    case 'request':
      if (event.token <= state.token || state.phase === 'writing' || (!event.read && !state.data))
        return state
      return {
        ...state,
        phase: event.read ? (state.data ? 'refreshing' : 'loading') : 'writing',
        token: event.token,
        error: event.background ? state.error : undefined,
      }
    case 'success':
    case 'failure':
      if (
        event.token !== state.token ||
        !['refreshing', 'loading', 'writing'].includes(state.phase)
      )
        return state
      if (event.type === 'failure') {
        const data =
          event.refreshed && event.refreshed.revision >= (state.data?.revision ?? 0)
            ? event.refreshed
            : state.data
        if (state.phase === 'refreshing' && data && needsRefresh(data))
          return { ...state, phase: 'reconnecting', missedReads: (state.missedReads ?? 0) + 1 }
        return { ...state, data, phase: 'error', error: event.error }
      }
      if (state.data && event.data.revision < state.data.revision)
        return {
          ...state,
          phase: 'error',
          error: 'Received an older project revision. Refresh before continuing.',
        }
      return {
        ...state,
        phase: 'ready',
        missedReads: undefined,
        data: event.data,
        screen: event.screen ?? state.screen,
      }
  }
}
export function needsRefresh(data: ProductionState) {
  return data.landing.queue.length > 0 || hasActiveWork(data)
}
export type Run = (action: ProductionAction, screen?: Screen) => void

export const phaseLabels: Record<Ticket['phase'], string> = {
  choice: 'Choose a build',
  decision: 'Needs a decision',
  failed: 'Failed',
  cancelled: 'Cancelled',
  paused: 'Paused',
  returned: 'Returned',
  researching: 'Researching',
  building: 'Building',
  backlog: 'Ready for research',
  queued: 'In landing queue',
  landed: 'Landed',
  rejected: 'Rejected',
}
export function ticketLabel(ticket: Pick<Ticket, 'phase' | 'result' | 'approval'>) {
  if (ticket.phase === 'queued' && ticket.approval) return 'Ready to merge'
  return ticket.phase === 'choice' && sharedPatch(ticket.result)
    ? 'Review shared patch'
    : phaseLabels[ticket.phase]
}
export function pauseDetail(reason?: 'manual' | 'shutdown') {
  return reason === 'shutdown'
    ? 'Paused when the app closed. Resume to continue.'
    : 'Work stays paused until you resume it.'
}

export function ticketActions(ticket: Pick<Ticket, 'phase' | 'research'>) {
  switch (ticket.phase) {
    case 'choice':
      return ['reject'] as const
    case 'backlog':
      return ['research', 'reject'] as const
    case 'decision':
      return ticket.research ? (['build', 'reject'] as const) : (['retry', 'reject'] as const)
    case 'researching':
    case 'building':
      return ['pause', 'cancel'] as const
    case 'paused':
      return ['resume', 'cancel'] as const
    case 'failed':
    case 'cancelled':
      return ['retry', 'reject'] as const
    case 'returned':
      return ['retry'] as const
    default:
      return [] as const
  }
}
