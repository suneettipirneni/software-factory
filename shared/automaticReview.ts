import type { Goal } from './loops.ts'
import { acceptanceChecks, pendingSuites } from './rechecks.ts'
import { sessionCode } from './sessionCode.ts'

// Only the harness can move a verified goal into review. Reconstruct the
// receipt from that checkpoint, never from chat text or editable task fields.
export function automaticEvidence(goal: Goal) {
  if (goal.visualReview) return
  const proof = verifiedEvidence(goal)
  if (proof) return { reviewAutomation: 'approved' as const, ...proof }
}

export function verifiedEvidence(goal: Goal) {
  if (
    goal.factoryFlow !== 'automatic-v1' ||
    goal.status !== 'review' ||
    goal.repair ||
    pendingSuites(goal).length
  )
    return
  const checks = acceptanceChecks(goal)
  const final = goal.steps.at(-1)
  if (
    !final ||
    final.role !== 'Reviewer' ||
    !checks.length ||
    final.criteria?.length !== checks.length ||
    final.criteria.some((c) => c.state !== 'pass' || !c.evidence.trim()) ||
    final.summary?.trim().split('\n').at(-1) !== 'VERDICT: PASS'
  )
    return
  const jobs = new Set<string>()
  const proof: string[] = []
  for (const slot of [2, 3, 4, 5]) {
    const step = goal.steps.findLast((s) => s.cycle === goal.cycle && s.slot === slot)
    if (
      !step ||
      (slot === 5 ? step !== final : step.role !== 'Tester') ||
      !step.job ||
      jobs.has(step.job) ||
      step.outcome !== 'completed' ||
      step.failed !== 0 ||
      step.verification?.state !== 'checked'
    )
      return
    jobs.add(step.job)
    proof.push(
      sessionCode(step.id) + ' · ' + (step.agent || step.role) + ' · ' + step.verification.reason,
    )
  }
  return {
    acceptance: checks.map((text) => ({ text, done: true })),
    evidence: [
      'Automatic review · Cycle ' + goal.cycle,
      ...proof,
      '',
      ...final.criteria.map((c, i) => i + 1 + '. ' + (c.state === 'pass' ? c.evidence : '')),
    ].join('\n'),
  }
}
