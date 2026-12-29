import type { Goal } from '../../shared/loops.ts'
import { suiteRetries } from '../../shared/rechecks.ts'

// Review notes may embed a shell command, tool error or criterion evidence.
// Keep the detailed report in Goals even when a later turn has already started.
export function teamGoalNote(goal: Goal) {
  if (
    goal.steps.some(
      (step) =>
        step.role === 'Reviewer' &&
        step.verification?.state === 'failed' &&
        step.verification.reason === goal.note,
    )
  ) {
    if (goal.stall)
      return 'Repeated failure. Add guidance and choose Resume to start the next cycle.'
    if (goal.status === 'exhausted')
      return 'Cycle limit reached. Open Goals to inspect the remaining checks.'
    return 'Changes requested. The team needs fresh verification.'
  }
  return goal.note
}

type TraceRow = {
  failure: { agent: string; cycle: number; job: string; id: number }
  count: number
  named?: number
  missing?: number
  overflow?: boolean
} & (
  | { phase: 'required' }
  | { phase: 'cleared'; pass: { agent: string; cycle: number; job: string; id: number } }
)

export function retryTrace(goal: Goal) {
  const groups = new Map<string, TraceRow>()
  for (const retry of suiteRetries(goal)) {
    const { failure } = retry
    const key = JSON.stringify([failure.job, retry.phase === 'cleared' ? retry.pass.job : null])
    const row = groups.get(key)
    if (row) row.count++
    else
      groups.set(
        key,
        retry.phase === 'required'
          ? { phase: 'required', failure, count: 1 }
          : { phase: 'cleared', failure, pass: retry.pass, count: 1 },
      )
    const group = groups.get(key)!
    if (retry.cases?.length) group.named = (group.named ?? 0) + retry.cases.length
    if (retry.phase === 'required' && retry.missing?.length)
      group.missing = (group.missing ?? 0) + retry.missing.length
    if (retry.overflow) group.overflow = true
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.phase === 'cleared') - Number(b.phase === 'cleared') ||
      b.failure.cycle - a.failure.cycle,
  )
}
