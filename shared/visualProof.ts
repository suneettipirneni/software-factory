import { z } from 'zod'
import type { Goal } from './loops.ts'

export const visualDecision = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('recording'), job: z.string(), file: z.uuid() }),
  z.strictObject({ kind: z.literal('alternative'), reason: z.string().max(1500) }),
])
export type VisualDecision = z.infer<typeof visualDecision>

// A filename is a candidate for human inspection, never evidence of playback.
export function visualProof(goal: Goal, decision?: VisualDecision) {
  if (!goal.visualReview) return { phase: 'off' } as const
  const recordings = goal.steps.flatMap((step) =>
    step.cycle === goal.cycle && step.outcome === 'completed' && step.role === 'Builder'
      ? (step.artifacts ?? []).filter(
          (file) => file.job === step.job && file.bytes > 0 && /\.(mp4|webm)$/i.test(file.name),
        )
      : [],
  )
  if (decision?.kind === 'alternative' && decision.reason.trim())
    return { phase: 'alternative', reason: decision.reason, recordings } as const
  if (decision?.kind === 'recording') {
    const matches = recordings.filter(
      (file) => file.job === decision.job && file.id === decision.file,
    )
    if (matches.length === 1) return { phase: 'confirmed', file: matches[0], recordings } as const
  }
  return {
    phase: 'pending',
    recordings,
    message: recordings.length
      ? 'Confirm the demo or document alternative proof.'
      : 'No Builder recording this cycle. Document alternative proof or request changes.',
  } as const
}
