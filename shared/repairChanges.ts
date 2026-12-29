import { z } from 'zod'

export type RepairChanges = {
  files: { path: string; patch: string }[]
  omitted: number
}

export type RepairReview = RepairChanges & {
  revision: string
  untracked: { id: string; path: string }[]
  hidden: number
  additions: { id: string; path: string; patch: string }[]
}

const token = z.string().regex(/^[a-f0-9]{64}$/)
const selected = z
  .array(token)
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length)
export const repairQuery = z.strictObject({ id: z.uuid(), selected: selected.default([]) })
export const repairProof = z.strictObject({ revision: token, selected, acknowledged: z.boolean() })
export type RepairProof = z.infer<typeof repairProof>

export function excludedFiles(review: RepairReview) {
  return review.omitted + review.hidden + review.untracked.length - review.additions.length
}
