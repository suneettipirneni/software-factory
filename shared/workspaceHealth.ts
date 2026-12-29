import { z } from 'zod'
import type { DiskUsage } from './diskUsage.ts'

export const healthRequest = z.strictObject({ action: z.enum(['status', 'retry-journal']) })
export type HealthRequest = z.infer<typeof healthRequest>
export type WorkspaceHealth = {
  disk: DiskUsage
  journal: { phase: 'clear' | 'pending'; pending: number }
  checkedAt: number
}
