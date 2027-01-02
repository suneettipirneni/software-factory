import { z } from 'zod'
export const modelId = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/)
export const reasoning = z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh'])
export const runtime = z.object({ model: modelId.optional(), effort: reasoning })
export type Runtime = z.infer<typeof runtime>
export type ModelChoice = {
  id: string
  default: boolean
  efforts: Runtime['effort'][]
  recommended?: Runtime['effort']
}

export function resolveModel(models: ModelChoice[], id?: string) {
  const matches = models.filter((m) => (id ? m.id === id : m.default))
  return matches.length === 1 ? matches[0] : undefined
}
