import type { Step } from '../../shared/loops.ts'
import type { assignmentOrigin } from './assignment.ts'

type Origin = ReturnType<typeof assignmentOrigin>['kind']
type Prior = Pick<
  Step,
  | 'cycle'
  | 'role'
  | 'outcome'
  | 'gate'
  | 'trial'
  | 'verification'
  | 'criteria'
  | 'summary'
  | 'failed'
>

// A cycle boundary alone is not failure evidence. In particular, optimization
// advances after a retained sample, and operators can explicitly request work.
export function cycleReturn(prior: Prior | undefined, cycle: number, origin: Origin) {
  if (!prior || origin !== 'agent' || prior.cycle + 1 !== cycle || prior.outcome !== 'completed')
    return
  if (prior.trial) return { kind: 'trial', label: 'Next trial' } as const
  if (prior.gate?.state === 'invalid' && prior.gate.regression)
    return { kind: 'retry', label: 'Regression' } as const
  if (prior.role !== 'Reviewer') return
  const gaps = prior.criteria?.flatMap((c, i) => (c.state === 'pass' ? [] : [i + 1])) ?? []
  if (gaps.length)
    return {
      kind: 'retry',
      label: gaps.length === 1 ? 'Recheck #' + gaps[0] : gaps.length + ' criteria to retry',
    } as const
  if (
    prior.failed ||
    (prior.verification && prior.verification.state !== 'checked') ||
    prior.summary?.trim().endsWith('VERDICT: REVISE')
  )
    return { kind: 'retry', label: 'Retry' } as const
}
