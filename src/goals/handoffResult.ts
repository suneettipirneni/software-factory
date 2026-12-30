import type { Goal, Step } from '../../shared/loops.ts'

// A failed command remains in the transcript. Its exit status alone does
// not tell us whether the harness rejected or advanced the assignment.
export function handoffResult(step: Step, next?: Step) {
  if (step.cancellation === 'requested') return { phase: 'pending', label: 'Cancelling' } as const
  if (step.cancellation === 'cancelled')
    return { phase: 'interrupted', label: 'Cancelled' } as const
  if (step.blockerId || !step.outcome) return
  const sameCycle = next && next.cycle === step.cycle && next.job !== step.job
  if (sameCycle && step.role === 'Reviewer' && next.role === 'Tester')
    return { phase: 'retried', label: 'Superseded' } as const
  if (
    sameCycle &&
    next.role === step.role &&
    next.slot !== undefined &&
    next.slot === step.slot &&
    (step.outcome !== 'completed' ||
      step.planning === 'retry' ||
      step.proofRetry ||
      !step.summary?.trim())
  )
    return { phase: 'retried', label: 'Retried' } as const
  if (step.outcome !== 'completed') return
  if (step.role === 'Lead' && step.planning === 'ready')
    return { phase: 'planned', label: 'Plan ready' } as const
  if (step.role === 'Builder' && step.failed && !step.gate && sameCycle && next.role !== 'Builder')
    return { phase: 'handoff', label: 'Handed off' } as const
}

export function stageResult(step: Step, next?: Step) {
  const handoff = handoffResult(step, next)
  if (handoff) return handoff
  if (step.blockerId) return { phase: 'question', label: 'Question' } as const
  if (!step.outcome) return { phase: 'pending', label: 'Pending' } as const
  if (step.outcome !== 'completed') return { phase: 'interrupted', label: step.outcome } as const
  if (step.gate?.state === 'met' && step.failed === 1)
    return { phase: 'baseline', label: 'Reproduced' } as const
  if (
    (step.verification && step.verification.state !== 'checked') ||
    step.failed ||
    step.trial?.state === 'rejected' ||
    step.planning === 'retry' ||
    step.planning === 'blocked' ||
    step.criteria?.some((check) => check.state !== 'pass') ||
    (step.role === 'Reviewer' && step.summary?.trim().endsWith('VERDICT: REVISE'))
  )
    return { phase: 'revise', label: 'Needs revision' } as const
  return {
    phase: 'complete',
    label:
      step.verification?.state === 'checked'
        ? 'Verified'
        : step.role === 'Lead'
          ? 'Planned'
          : 'Complete',
  } as const
}

// A Reviewer can accept the output while the harness still lacks a clean
// independent run. Keep raw command failures in the individual handoff.
export function deliverySummary(goal: Goal, progress: { checked: number; testers: number }) {
  const reviewer = goal.steps.at(-1)
  if (
    goal.status !== 'exhausted' ||
    reviewer?.role !== 'Reviewer' ||
    reviewer.cycle !== goal.cycle ||
    reviewer.verification?.state !== 'failed' ||
    reviewer.verification.reason !== goal.note ||
    !goal.note.startsWith('Cycle limit reached. Tester ') ||
    progress.checked >= progress.testers
  )
    return goal.note
  const accepted =
    reviewer.criteria?.length &&
    reviewer.criteria.every((c) => c.state === 'pass') &&
    reviewer.summary?.trim().endsWith('VERDICT: PASS')
  const missing = progress.testers - progress.checked
  return (
    'Cycle limit reached. ' +
    (accepted ? 'The reviewer accepted the result, but ' : '') +
    missing +
    (missing === 1
      ? ' independent check still needs verification.'
      : ' independent checks still need verification.') +
    ' See the Tester handoffs below.'
  )
}
