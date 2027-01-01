import { z } from 'zod'
import { goalInput } from './loops.ts'

// A working brief may be incomplete. Starting it still requires the full
// goalInput contract, including at least one criterion and matching source.
export const draftInput = goalInput.extend({
  // Display-only attribution. The strict launch schema excludes this field.
  sessionLabel: z.strictObject({ repo: goalInput.shape.repo, id: z.int().positive() }).optional(),
  title: z.string().trim().max(120),
  instructions: z.string().trim().max(16000),
  checks: z.array(z.string().trim().min(1).max(500)).max(12),
})
export const goalDraft = z.strictObject({
  id: z.uuid(),
  revision: z.uuid(),
  updated: z.number().int().nonnegative(),
  input: draftInput,
})
export type GoalDraft = z.infer<typeof goalDraft>
export const draftRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({
    action: z.literal('save'),
    id: z.uuid(),
    revision: z.uuid().optional(),
    input: draftInput,
  }),
  z.strictObject({ action: z.literal('discard'), id: z.uuid(), revision: z.uuid() }),
])
export type DraftRequest = z.infer<typeof draftRequest>
