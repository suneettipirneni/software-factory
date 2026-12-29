// SQLite ticket IDs occupy the negative half of the task namespace. Preserve
// those IDs for joins and make scheduled work distinguishable in user-facing links.
export function sessionCode(id: number) {
  return id < 0 ? 'SF-S' + Math.abs(id) : 'SF-' + id
}
