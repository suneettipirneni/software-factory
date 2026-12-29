import { deliveryResult, type DeliveryRequest } from '../../shared/repairDelivery.ts'
import type { Checkout, ScopeList, TransferResult } from '../../shared/scopes.ts'
import type { DeliveryState } from './RepairDeliveryView.tsx'

type Event =
  | { type: 'submit'; branch?: string }
  | { type: 'failed'; message: string }
  | { type: 'downloaded' }
  | { type: 'created'; checkout: Checkout; result: TransferResult }
  | { type: 'open' }
  | { type: 'dismiss' }

export function deliveryTransition(state: DeliveryState, event: Event): DeliveryState {
  switch (state.phase) {
    case 'verifying':
    case 'staging':
      if (event.type === 'failed') return { phase: 'failed', message: event.message }
      if (event.type === 'downloaded' && state.phase === 'verifying') return { phase: 'downloaded' }
      if (
        event.type === 'created' &&
        state.phase === 'staging' &&
        state.branch === event.checkout.branch
      )
        return { phase: 'created', checkout: event.checkout, result: event.result }
      return state
    case 'opening':
      return event.type === 'failed' ? { ...state, phase: 'created', error: event.message } : state
    case 'created':
      if (event.type === 'open') return { ...state, phase: 'opening', error: undefined }
      break
    case 'idle':
    case 'failed':
      if (event.type === 'submit')
        return event.branch === undefined
          ? { phase: 'verifying' }
          : { phase: 'staging', branch: event.branch }
      break
    case 'downloaded':
      break
  }
  return event.type === 'dismiss' ? { phase: 'idle' } : state
}

export function confirmDelivery(
  input: DeliveryRequest,
  raw: unknown,
  source: string,
  patch: () => string,
) {
  const { data } = deliveryResult.safeParse(raw)
  if (
    !data ||
    data.action !== input.action ||
    data.id !== input.id ||
    data.head !== input.head ||
    data.revision !== input.revision ||
    (data.action === 'download'
      ? data.patch !== patch()
      : input.action !== 'stage' ||
        input.attempt !== data.attempt ||
        data.checkout.id === source ||
        data.checkout.branch !== input.branch ||
        data.checkout.head !== input.head)
  )
    throw Error('The delivery response did not match the approved fix. Refresh the review.')
  return data
}

export function confirmDestination(list: ScopeList, source: string, checkout: Checkout) {
  const matches = list.choices.filter((row) => row.id === checkout.id)
  const [row] = matches
  if (
    list.selected !== source ||
    checkout.id === source ||
    matches.length !== 1 ||
    row.root ||
    row.main ||
    row.locked ||
    row.head !== checkout.head ||
    row.branch !== checkout.branch ||
    row.path !== checkout.path
  )
    throw Error('The delivery checkout changed or is unavailable.')
}
