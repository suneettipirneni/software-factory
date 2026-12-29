import {
  teamDeliveryCheck,
  teamDeliveryPage,
  type TeamDeliveryPin,
  type TeamDeliveryRow as DeliveryRow,
} from '../../shared/teamDeliveries.ts'
import { deliveryPage, deliveryCheck, type DeliveryStatus } from '../../shared/deliveryReceipt.ts'
export type HistoryState =
  | { phase: 'closed' | 'loading' }
  | { phase: 'failed'; message: string }
  | {
      phase: 'ready' | 'checking' | 'opening'
      rows: DeliveryRow[]
      attempts: Record<string, DeliveryStatus>
      active?: string
      error?: string
    }

type Binding = { goal: string; head: string; source: string }
export function readDeliveries(pin: Binding, raw: unknown) {
  const { data } = deliveryPage.safeParse(raw)
  if (!data || data.source !== pin.source || data.goal !== pin.goal || data.head !== pin.head)
    throw Error('History did not match this repair.')
  return data.rows
}

export function checkedStatus(row: DeliveryRow, raw: unknown) {
  const { data } = deliveryCheck.safeParse(raw)
  // Both values have been parsed with the strict row schema. Require every
  // immutable field, including the exact target ID and creation checkpoint.
  if (!data || !('target' in row) || JSON.stringify(data.row) !== JSON.stringify(row))
    throw Error('The delivery changed. Refresh the history before continuing.')
  return data.status
}

function samePin(a: TeamDeliveryPin, b: TeamDeliveryPin) {
  return (
    a.project === b.project &&
    a.id === b.id &&
    a.root === b.root &&
    a.target === b.target &&
    a.head === b.head &&
    a.revision === b.revision
  )
}
export function readTeamDeliveries(pin: TeamDeliveryPin, source: string, raw: unknown) {
  const { data } = teamDeliveryPage.safeParse(raw)
  if (
    !data ||
    !samePin(pin, data.pin) ||
    source === pin.target ||
    data.rows.some((row) => 'target' in row && row.target === source)
  )
    throw Error('Deliveries did not match this approval.')
  return data.rows
}
export function checkedTeamStatus(pin: TeamDeliveryPin, row: DeliveryRow, raw: unknown) {
  const { data } = teamDeliveryCheck.safeParse(raw)
  if (!data || !samePin(pin, data.pin) || JSON.stringify(row) !== JSON.stringify(data.row))
    throw Error('The delivery changed. Refresh the fix before continuing.')
  return data.status
}

type Event =
  | { type: 'show' | 'close' | 'refresh' }
  | { type: 'received'; rows: DeliveryRow[] }
  | { type: 'check' | 'open'; attempt: string }
  | { type: 'checked'; attempt: string; status: DeliveryStatus }
  | { type: 'failed'; message: string; invalidate?: boolean }

export function historyTransition(state: HistoryState, event: Event): HistoryState {
  if (event.type === 'close') return { phase: 'closed' }
  if (state.phase === 'closed') return event.type === 'show' ? { phase: 'loading' } : state
  if (state.phase === 'loading') {
    if (event.type === 'received') return { phase: 'ready', rows: event.rows, attempts: {} }
    if (event.type === 'failed') return { phase: 'failed', message: event.message }
    return state
  }
  if (state.phase === 'failed' || state.phase === 'ready') {
    if (event.type === 'refresh') return { phase: 'loading' }
    if (state.phase === 'failed' || (event.type !== 'check' && event.type !== 'open')) return state
    const row = state.rows.find((r) => r.attempt === event.attempt)
    if (
      !row ||
      !('target' in row) ||
      (event.type === 'open' && state.attempts[event.attempt] === 'unavailable')
    )
      return state
    const attempts = { ...state.attempts }
    // A failed retry cannot lift a lock. Discard old positive checks as
    // soon as verification starts, but keep a known refusal until replaced.
    if (attempts[row.attempt] !== 'unavailable') delete attempts[row.attempt]
    return {
      phase: event.type === 'open' ? 'opening' : 'checking',
      rows: state.rows,
      active: event.attempt,
      attempts,
    }
  }
  if (!('rows' in state)) return state
  const { rows, attempts } = state
  if (event.type === 'failed')
    return event.invalidate
      ? { phase: 'failed', message: event.message }
      : { phase: 'ready', rows, attempts, error: event.message }
  if (event.type === 'checked' && state.active === event.attempt)
    return { phase: 'ready', rows, attempts: { ...attempts, [event.attempt]: event.status } }
  return state
}
