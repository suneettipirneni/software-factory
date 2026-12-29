import { createHash } from 'node:crypto'

// Derive the revision from the stored JSON so scheduler edits and service
// restarts participate in the same check without a separate version table.
export function revisionOf(value: unknown) {
  if (value === undefined) return 'missing'
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function revisionsOf(snapshot: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(snapshot).map(([key, value]) => [key, revisionOf(value)]),
  )
}
