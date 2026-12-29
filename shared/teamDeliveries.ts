import { z } from 'zod'
import { deliveryCheck, deliveryIdentity, type DeliveryReceipt } from './deliveryReceipt.ts'
import { repairIdentity } from './repairReceipt.ts'

const { project, id, root, head } = repairIdentity.shape
const { revision, source, attempt } = deliveryIdentity.shape
const pin = z.strictObject({ project, id, root, head, revision, target: source })
export type TeamDeliveryPin = z.infer<typeof pin>
const updated = z.int().nonnegative().max(8_640_000_000_000_000)
export const teamDeliveryRequest = z.discriminatedUnion('action', [
  pin.extend({ action: z.literal('list') }),
  pin.extend({ action: z.literal('check'), attempt, updated }),
])
export type TeamDeliveryRequest = z.infer<typeof teamDeliveryRequest>

// An explicit read can expose branch metadata and an opaque checkout ID.
// No task/goal identity, patches, file names, digests or paths are returned.
const attemptInfo = deliveryIdentity
  .omit({ source: true, goal: true, expected: true })
  .extend({ updated })
export const teamDeliveryRow = z.discriminatedUnion('phase', [
  attemptInfo.extend({ phase: z.enum(['creating', 'failed']) }),
  attemptInfo.extend({ phase: z.enum(['created', 'staged', 'incomplete']), target: source }),
])
export type TeamDeliveryRow = z.infer<typeof teamDeliveryRow>
export function shareDelivery({
  expected: _,
  source: __,
  goal: ___,
  ...row
}: DeliveryReceipt): TeamDeliveryRow {
  return teamDeliveryRow.parse(row)
}

function belongs(binding: TeamDeliveryPin, row: TeamDeliveryRow) {
  return (
    row.head === binding.head &&
    row.revision === binding.revision &&
    (!('target' in row) || row.target !== binding.target)
  )
}
export const teamDeliveryPage = z
  .strictObject({ pin, rows: z.array(teamDeliveryRow).min(1).max(50) })
  .refine(
    ({ pin, rows }) =>
      rows.every((row, i) => belongs(pin, row) && (!i || row.updated < rows[i - 1].updated)) &&
      new Set(rows.map((r) => r.attempt.toLowerCase())).size === rows.length,
  )
export const teamDeliveryCheck = z
  .strictObject({ pin, row: teamDeliveryRow, status: deliveryCheck.shape.status })
  .refine(({ pin, row }) => 'target' in row && belongs(pin, row))
