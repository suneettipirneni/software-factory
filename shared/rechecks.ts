import type { Goal } from './loops.ts'

export type Criterion = { state: 'missing' } | { state: 'pass' | 'fail'; evidence: string }
export type SuiteResult = { command: string; state: 'failed' | 'passed' }

// A different Tester in the same pipeline cannot clear another slot's failure.
// Ignore interrupted attempts even if their partial journal includes a pass.
export function pendingSuites(g: Goal) {
  const pending = new Map<string, { command: string; slot: number; cycle: number }>()
  for (const step of g.steps) {
    if (step.role !== 'Tester' || step.outcome !== 'completed') continue
    const slot = g.pipeline ? step.slot : 0
    if (slot === undefined) continue
    for (const { command, state } of step.suites ?? []) {
      const key = slot + ':' + command
      if (state === 'failed') pending.set(key, { command, slot, cycle: step.cycle })
      else if (
        state === 'passed' &&
        !step.failed &&
        step.verification?.state === 'checked' &&
        step.summary?.trim()
      )
        pending.delete(key)
    }
  }
  return [...pending.values()]
}

export function latestReview(g: Goal) {
  return g.steps.findLast((s) => s.role === 'Reviewer' && s.outcome === 'completed' && s.criteria)
}
