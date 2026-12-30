import type { Artifact } from '../../shared/artifacts.ts'
import type { VisualDecision, visualProof } from '../../shared/visualProof.ts'
import { sameClip } from './demoReview.ts'

type Proof = ReturnType<typeof visualProof>
type Coverage = Extract<VisualDecision, { kind: 'coverage' }>
type Source = 'recording' | 'operator'

// Resolve the frozen gallery item against the current review before offering
// an action. Preserve earlier assignments, including unfinished observations.
export function clipPlan(
  proof: Proof,
  decision: VisualDecision | undefined,
  operator: Artifact[],
  file: Artifact,
  kind: Source,
) {
  if (
    proof.phase !== 'pending' ||
    !proof.reviewer ||
    !proof.checks.length ||
    proof.checks.length > 64
  )
    return
  if (
    decision &&
    (decision.kind !== 'coverage' ||
      decision.reviewer !== proof.reviewer ||
      decision.rows.length !== proof.checks.length ||
      decision.rows.some((row, i) => row.text !== proof.checks[i]))
  )
    return
  const source = kind === 'operator' ? operator : proof.recordings
  const matches = source.filter((f) => f.id === file.id && f.job === file.job)
  if (
    matches.length !== 1 ||
    !sameClip(matches[0], file) ||
    !file.bytes ||
    (kind === 'operator' && file.job !== proof.reviewer)
  )
    return
  const rows = proof.checks.map((text, i) => ({ text, evidence: decision?.rows[i].evidence }))
  const available = rows.flatMap((row, i) => (row.evidence ? [] : [i]))
  if (!available.length) return
  const claims = kind === 'recording' ? matches[0].checks : undefined
  const suggested = claims?.every((n) => n <= rows.length)
    ? available.filter((i) => claims.includes(i + 1))
    : []
  const evidence = { kind, job: file.job, file: file.id }
  return { reviewer: proof.reviewer, rows, available, suggested, evidence }
}
type Plan = NonNullable<ReturnType<typeof clipPlan>>
export type Selection =
  | { phase: 'closed' }
  | { phase: 'choosing'; selected: number[] }
  | { phase: 'confirmed'; decision: Coverage }
type Event = { type: 'open' | 'cancel' | 'confirm' } | { type: 'toggle'; index: number }

export function selectCoverage(plan: Plan, state: Selection, event: Event): Selection {
  if (state.phase === 'closed')
    return event.type === 'open' ? { phase: 'choosing', selected: [] } : state
  if (state.phase !== 'choosing') return state
  if (event.type === 'cancel') return { phase: 'closed' }
  const { selected } = state
  if (event.type === 'toggle' && plan.available.includes(event.index))
    return {
      phase: 'choosing',
      selected: selected.includes(event.index)
        ? selected.filter((i) => i !== event.index)
        : [...selected, event.index],
    }
  if (
    event.type !== 'confirm' ||
    !selected.length ||
    selected.some((i) => !plan.available.includes(i))
  )
    return state
  return {
    phase: 'confirmed',
    decision: {
      kind: 'coverage',
      reviewer: plan.reviewer,
      rows: plan.rows.map((row, i) =>
        selected.includes(i) ? { ...row, evidence: plan.evidence } : row,
      ),
    },
  }
}
