import type { WorkUpdate } from '../../shared/production/contracts.ts'

// Worker copies own separate log arrays, including concurrent runs of the same ticket.
const rooms = new WeakMap<WorkUpdate[], (row: WorkUpdate) => void>()
export function subscribe(rows: WorkUpdate[], listener: (row: WorkUpdate) => void) {
  rooms.set(rows, listener)
  return () => {
    if (rooms.get(rows) === listener) rooms.delete(rows)
  }
}
export function published(rows: WorkUpdate[], row: WorkUpdate) {
  if (row.kind === 'finding' || row.kind === 'handoff' || row.kind === 'reply')
    rooms.get(rows)?.(row)
}
