import { z } from 'zod'
import { repairProof } from './repairChanges.ts'
import { repairIdentity } from './repairReceipt.ts'

const { branch, head } = repairIdentity.shape
const pin = { id: z.uuid(), revision: repairProof.shape.revision, head }
export const deliveryRequest = z.discriminatedUnion('action', [
  z.strictObject({ ...pin, action: z.literal('download') }),
  z.strictObject({ ...pin, action: z.literal('stage'), attempt: z.uuid().toLowerCase(), branch }),
])
export type DeliveryRequest = z.infer<typeof deliveryRequest>

const checkout = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{24}$/),
  path: z.string().min(1),
  name: z.string().min(1),
  branch,
  head,
  main: z.literal(false),
  root: z.literal(false),
  locked: z.literal(false).optional(),
})
export const deliveryResult = z.discriminatedUnion('action', [
  z.strictObject({
    ...pin,
    action: z.literal('download'),
    patch: z
      .string()
      .min(1)
      .max(1024 * 1024),
  }),
  z.strictObject({
    ...pin,
    action: z.literal('stage'),
    attempt: z.uuid(),
    checkout,
    result: z.discriminatedUnion('phase', [
      z.strictObject({ phase: z.literal('staged') }),
      z.strictObject({ phase: z.literal('incomplete'), message: z.string().min(1) }),
    ]),
  }),
])
export type DeliveryResult = z.infer<typeof deliveryResult>
