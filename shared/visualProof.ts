import { acceptanceChecks } from './rechecks.ts'
import type { Artifact } from './artifacts.ts'
import { z } from 'zod'
import type { Goal } from './loops.ts'

const recording = z.strictObject({ kind: z.literal('recording'), job: z.string(), file: z.uuid() })
const alternative = z.strictObject({ kind: z.literal('alternative'), reason: z.string().max(1500) })
const evidence = z.discriminatedUnion('kind', [
  recording,
  alternative,
  z.strictObject({ kind: z.literal('operator'), job: z.string(), file: z.uuid() }),
])
export type VisualEvidence = z.infer<typeof evidence>
const coverage = z.strictObject({
  kind: z.literal('coverage'),
  reviewer: z.string().min(1),
  rows: z
    .array(z.strictObject({ text: z.string().min(1).max(20000), evidence: evidence.optional() }))
    .min(1)
    .max(64),
})
export const visualDecision = z.discriminatedUnion('kind', [recording, alternative, coverage])
export type VisualDecision = z.infer<typeof visualDecision>

// A filename is a candidate for human inspection, never evidence of playback.
export function visualProof(goal: Goal, decision?: VisualDecision, operator: Artifact[] = []) {
  if (!goal.visualReview) return { phase: 'off' } as const
  const recordings = goal.steps.flatMap((step) =>
    step.cycle === goal.cycle && step.outcome === 'completed' && step.role === 'Builder'
      ? (step.artifacts ?? []).filter(
          (file) => file.job === step.job && file.bytes > 0 && /\.(mp4|webm)$/i.test(file.name),
        )
      : [],
  )
  const reviewer = goal.steps.at(-1)?.job
  const checks = acceptanceChecks(goal)
  const scope = { recordings, checks, reviewer }
  if (decision?.kind === 'coverage') {
    const matches =
      decision.reviewer === reviewer &&
      decision.rows.length === checks.length &&
      checks.every((text, i) => text === decision.rows[i].text)
    const rows = checks.map((text, i) => {
      const evidence = matches ? decision.rows[i].evidence : undefined
      if (!evidence || evidence.kind === 'alternative')
        return { text, evidence, verified: !!evidence?.reason.trim(), file: undefined }
      const source = evidence.kind === 'operator' ? operator : recordings
      const found = source.filter(
        (f) =>
          f.job === evidence.job &&
          f.id === evidence.file &&
          f.bytes > 0 &&
          (evidence.kind !== 'operator' || f.job === reviewer),
      )
      const file = found.length === 1 ? found[0] : undefined
      return { text, evidence, verified: !!file, file }
    })
    const missing = rows.filter((r) => !r.verified).length
    if (!matches || missing || !rows.length)
      return {
        ...scope,
        phase: 'pending',
        rows,
        message: 'Verify visual proof for every check.',
      } as const
    return { ...scope, phase: 'covered', rows } as const
  }
  if (decision?.kind === 'alternative' && decision.reason.trim())
    return { phase: 'alternative', reason: decision.reason, ...scope } as const
  if (decision?.kind === 'recording') {
    const matches = recordings.filter(
      (file) => file.job === decision.job && file.id === decision.file,
    )
    if (matches.length === 1) return { phase: 'confirmed', file: matches[0], ...scope } as const
  }
  return {
    phase: 'pending',
    ...scope,
    message: recordings.length
      ? 'Confirm the demo or document alternative proof.'
      : 'No Builder recording this cycle. Document alternative proof or request changes.',
  } as const
}
