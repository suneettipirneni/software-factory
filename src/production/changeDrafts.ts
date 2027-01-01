import type { Ticket } from '../../shared/production/contracts.ts'

type Version = { commit: string; brief?: Ticket['boardSnapshot'] }
export type ChangeDraft = { changes: string; editing?: Version }
type Event =
  | { type: 'edit'; key: string; changes: string }
  | { type: 'review'; key: string; editing?: Version }
  | { type: 'sent'; key: string; draft: ChangeDraft }

// Sign-off may unmount while another assignment holds the landing queue.
// Keep the version the operator reviewed until explicitly reopened.
export function changeDrafts(state: Map<string, ChangeDraft>, event: Event) {
  const prior = state.get(event.key)
  const next = new Map(state)
  if (event.type === 'sent') {
    if (prior !== event.draft) return state
    next.delete(event.key)
  } else if (event.type === 'edit') {
    next.set(event.key, { ...prior, changes: event.changes })
  } else {
    next.set(event.key, { changes: prior?.changes ?? '', editing: event.editing })
  }
  return next
}
