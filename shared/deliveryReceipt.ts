import { z } from 'zod'
import { repairIdentity } from './repairReceipt.ts'
import { repairProof } from './repairChanges.ts'

const { branch, head } = repairIdentity.shape
const checkout = z.string().regex(/^[a-f0-9]{24}$/)
const pin = { goal: z.uuid(), head }
export const deliveryIdentity = z.strictObject({
  ...pin,
  attempt: z.uuid(),
  source: checkout,
  branch,
  revision: repairProof.shape.revision,
  expected: repairProof.shape.revision,
  count: z.int().min(1).max(50),
})
export type DeliveryIdentity = z.infer<typeof deliveryIdentity>

export const deliveryAdvance = z.discriminatedUnion('phase', [
  z.strictObject({ phase: z.literal('created'), target: checkout }),
  z.strictObject({ phase: z.literal('failed') }),
  z.strictObject({ phase: z.literal('staged') }),
  z.strictObject({ phase: z.literal('incomplete') }),
])
export type DeliveryAdvance = z.infer<typeof deliveryAdvance>
// The history view formats each timestamp as a real JavaScript Date.
const timestamp = z.int().nonnegative().max(8_640_000_000_000_000)
const saved = deliveryIdentity.extend({ updated: timestamp })
export const deliveryReceipt = z
  .discriminatedUnion('phase', [
    saved.extend({ phase: z.enum(['creating', 'failed']) }),
    saved.extend({ phase: z.enum(['created', 'staged', 'incomplete']), target: checkout }),
  ])
  .refine((row) => !('target' in row) || row.target !== row.source)
export type DeliveryReceipt = z.infer<typeof deliveryReceipt>

// The replay digest lives only in the originating journal. No filesystem
// paths, patch contents or job details cross the history boundary.
const summary = saved.omit({ expected: true })
export const deliveryRow = z
  .discriminatedUnion('phase', [
    summary.extend({ phase: z.enum(['creating', 'failed']) }),
    summary.extend({ phase: z.enum(['created', 'staged', 'incomplete']), target: checkout }),
  ])
  .refine((row) => !('target' in row) || row.target !== row.source)
export type DeliveryRow = z.infer<typeof deliveryRow>
export const deliveryHistoryRequest = z.discriminatedUnion('action', [
  z.strictObject({ ...pin, action: z.literal('list') }),
  z.strictObject({
    ...pin,
    action: z.literal('check'),
    attempt: z.uuid().toLowerCase(),
    updated: timestamp,
  }),
])
export type DeliveryHistoryRequest = z.infer<typeof deliveryHistoryRequest>
const binding = { ...pin, source: checkout }
export const deliveryPage = z
  .strictObject({ ...binding, rows: z.array(deliveryRow).max(50) })
  .refine(
    (page) =>
      page.rows.every(
        (row, i) =>
          row.goal === page.goal &&
          row.head === page.head &&
          row.source === page.source &&
          (!i || row.updated < page.rows[i - 1].updated),
      ) && new Set(page.rows.map((r) => r.attempt)).size === page.rows.length,
  )
export const deliveryCheck = z.strictObject({
  row: deliveryRow,
  status: z.enum(['matches', 'changed', 'unavailable']),
})
export type DeliveryStatus = z.infer<typeof deliveryCheck>['status']
