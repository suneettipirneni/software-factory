import { sessionCode } from './sessionCode.ts'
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

export const teamCheckLimit = 4
export const teamCheckLength = 500
export function remainingTeamChecks(g: Goal) {
  return Math.max(0, teamCheckLimit - (g.guides ?? []).filter((guide) => guide.required).length)
}

// The admission brief stays immutable. Check order is the journal order,
// including when a Team request and a delivery revision share a cycle.
export function revisionChecks(g: Goal, cycle = g.cycle, before = g.steps.length) {
  let number = 0
  return (g.guides ?? []).flatMap((guide) => {
    if (guide.required) {
      const index = g.steps.findIndex((s) => s.job === guide.job)
      if (index < 0 || index >= before || g.steps[index].cycle > cycle) return []
      return [
        {
          index: guide.index,
          required: true,
          text: 'Team check ' + ++number + ' · ' + g.feedback[guide.index],
        },
      ]
    }
    if (!guide.revision) return []
    const source = g.steps.find((s) => s.job === guide.job && s.role === 'Reviewer')
    if (!source || source.cycle >= cycle) return []
    return [
      {
        required: false,
        index: guide.index,
        text:
          'Verify all changes requested on ' + sessionCode(source.id) + ' · Cycle ' + source.cycle,
      },
    ]
  })
}
export function acceptanceChecks(g: Goal, cycle = g.cycle, before = g.steps.length) {
  return [...g.checks, ...revisionChecks(g, cycle, before).map((r) => r.text)]
}
