import { createHash } from 'node:crypto'
import { z } from 'zod'
import { caseLimit } from '../../shared/rechecks.ts'

// Keep only identities. A checkpoint must never replay shell input, test
// output or arbitrary plan text into another turn's instructions.
export function fingerprint(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

const identity = z.string().regex(/^[a-f0-9]{64}$/)
export const failureLimit = 32
export const checkpoint = z.strictObject({
  check: z.enum(['edited', 'checked', 'masked', 'empty']),
  selection: z
    .array(z.string().regex(/^(?:node|js|python):[a-f0-9]{64}$/))
    .max(128)
    .optional(),
  openSteps: z.boolean(),
  overflow: z.boolean(),
  failures: z
    .array(
      z.strictObject({
        key: identity,
        names: z.array(identity).max(caseLimit),
        attempts: z.number().int().positive(),
        overflow: z.boolean(),
      }),
    )
    .max(failureLimit),
})
export type VerificationHistory = z.infer<typeof checkpoint>
