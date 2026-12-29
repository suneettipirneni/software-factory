import type { RepairReceipt } from '../../shared/repairReceipt.ts'
import type { Preparation } from '../../shared/repairs.ts'

export type RepairFlow =
  | { phase: 'idle' }
  | { phase: 'editing' }
  | { phase: 'recovering'; id: string }
  | { phase: 'recovered'; request: Preparation }
  | { phase: 'saving'; request: Preparation }
  | { phase: 'refused'; request: Preparation; message: string }
  | { phase: 'saved'; receipt: RepairReceipt }
  | { phase: 'opening'; receipt: RepairReceipt }
  | { phase: 'unavailable'; receipt: RepairReceipt; message: string }

type Event =
  | { type: 'edit' | 'close' }
  | { type: 'recover'; id: string }
  | { type: 'restored'; request: Preparation }
  | { type: 'submit'; request: Preparation }
  | { type: 'confirmed' | 'open'; receipt: RepairReceipt }
  | { type: 'error'; id: string; message: string }

export function repairTransition(state: RepairFlow, event: Event): RepairFlow {
  switch (event.type) {
    case 'recover':
      return state.phase === 'idle' ? { phase: 'recovering', id: event.id } : state
    case 'restored':
      return state.phase === 'recovering' && state.id === event.request.id
        ? { phase: 'recovered', request: event.request }
        : state
    case 'edit':
      return state.phase === 'idle' || state.phase === 'refused' ? { phase: 'editing' } : state
    case 'close':
      return state.phase === 'saving' || state.phase === 'opening' ? state : { phase: 'idle' }
    case 'submit':
      return state.phase === 'editing' ||
        ((state.phase === 'recovered' || state.phase === 'refused') &&
          state.request === event.request)
        ? { phase: 'saving', request: event.request }
        : state
    case 'confirmed': {
      const { receipt } = event
      if (state.phase !== 'saving' || receipt.phase !== 'ready') return state
      const { id, branch, topic, root } = state.request
      return receipt.id === id &&
        receipt.root === root &&
        receipt.branch === branch &&
        receipt.head === topic.head
        ? { phase: 'saved', receipt }
        : state
    }
    case 'open':
      return (state.phase === 'idle' ||
        ((state.phase === 'saved' || state.phase === 'unavailable') &&
          state.receipt.id === event.receipt.id)) &&
        event.receipt.phase === 'ready'
        ? { phase: 'opening', receipt: event.receipt }
        : state
    case 'error':
      if (state.phase === 'saving' && event.id === state.request.id)
        return { phase: 'refused', request: state.request, message: event.message }
      if (state.phase === 'opening' && event.id === state.receipt.id)
        return { phase: 'unavailable', receipt: state.receipt, message: event.message }
      return state
  }
}
