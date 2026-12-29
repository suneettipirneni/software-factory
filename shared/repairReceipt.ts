import { z } from 'zod'

const target = z.string().regex(/^[a-f0-9]{24}$/)
export const repairIdentity = z.strictObject({
  id: z.uuid().toLowerCase(),
  project: z.string().max(140).regex(/\S/),
  root: z.string().max(180).regex(/\S/),
  branch: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,79}$/)
    .refine(
      (name) =>
        name !== 'HEAD' &&
        !name.includes('..') &&
        !name.endsWith('.') &&
        name.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.lock')),
    ),
  head: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  title: z.string().max(120).regex(/\S/),
})

export const repairAdvance = z.discriminatedUnion('phase', [
  z.strictObject({ phase: z.literal('created'), target }),
  z.strictObject({ phase: z.literal('failed') }),
  z.strictObject({ phase: z.literal('ready') }),
])

const receipt = repairIdentity.extend({ updated: z.int().nonnegative() })
export const repairCursor = receipt.pick({ updated: true, id: true })
export const repairReceipt = z.discriminatedUnion('phase', [
  receipt.extend({ phase: z.enum(['creating', 'failed']) }),
  receipt.extend({ phase: z.enum(['created', 'ready']), target }),
])

export type RepairIdentity = z.infer<typeof repairIdentity>
export type RepairAdvance = z.infer<typeof repairAdvance>
export type RepairReceipt = z.infer<typeof repairReceipt>

export const previousPhase = { created: 'creating', failed: 'creating', ready: 'created' } as const

// Readers may miss intermediate saves, but a terminal receipt cannot be
// rewritten. Child progress is independent of this creation lifecycle.
export function followsReceipt(previous: RepairReceipt, next: RepairReceipt) {
  if (
    previous.id !== next.id ||
    previous.project !== next.project ||
    previous.root !== next.root ||
    previous.digest !== next.digest ||
    previous.head !== next.head ||
    previous.title !== next.title ||
    previous.branch !== next.branch ||
    ('target' in previous && (!('target' in next) || previous.target !== next.target))
  )
    return false
  if (previous.phase === next.phase) return previous.updated === next.updated
  if (next.updated <= previous.updated || next.phase === 'creating') return false
  return (
    previousPhase[next.phase] === previous.phase ||
    (previous.phase === 'creating' && next.phase === 'ready')
  )
}
