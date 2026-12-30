import { assignmentsMatch } from './workSplit.ts'
import { goalTransition, type Goal } from './loops.ts'
import { acceptanceChecks, pendingSuites } from './rechecks.ts'
import { sessionCode } from './sessionCode.ts'

// The review desk, Team queue and durable checkpoint describe the same hold.
export function outputHold(goal: Goal) {
  const guard = goal.outputGuard
  if (guard?.phase !== 'held') return
  switch (guard.reason) {
    case 'checkout-changed':
      return {
        target: 'checkout',
        note: 'The Git checkout changed during verification. Recheck the current changes before approving.',
      } as const
    case 'checkout-unavailable':
      return {
        target: 'checkout',
        note: 'Factory could not confirm a stable Git checkout. Inspect the current changes before approving.',
      } as const
    case 'changed':
      return {
        target: 'files',
        note: 'A Builder file changed during verification. Recheck the current files before approving.',
      } as const
    case 'unavailable':
      return {
        target: 'files',
        note: 'Factory could not verify the Builder files. Inspect the current changes before approving.',
      } as const
  }
}

// Only the harness can move a verified goal into review. Reconstruct the
// receipt from that checkpoint, never from chat text or editable task fields.
export function automaticEvidence(goal: Goal) {
  if (goal.visualReview || (goal.testGuard && goal.testGuard.phase !== 'verified')) return
  const proof = verifiedEvidence(goal)
  if (proof) return { reviewAutomation: 'approved' as const, ...proof }
}

export function verifiedEvidence(goal: Goal) {
  if (
    goal.factoryFlow !== 'automatic-v1' ||
    goal.status !== 'review' ||
    (goal.outputGuard && goal.outputGuard.phase !== 'verified') ||
    goal.repair ||
    !assignmentsMatch(goal) ||
    pendingSuites(goal).length
  )
    return
  const retry = goal.verificationRetry
  if (retry?.cycle === goal.cycle) {
    const start = goal.steps.findIndex((s) => s.job === retry.job)
    if (
      start < 0 ||
      [2, 3, 4, 5].some(
        (slot) =>
          goal.steps.findLastIndex((s) => s.cycle === goal.cycle && s.slot === slot) <= start,
      )
    )
      return
  }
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

type ReviewTask =
  import('../src/tasks/types.ts').Task | import('./contracts.ts').LocalState['tasks'][number]

// The same operator edits veto a new decision and retire a pending one.
export function untouchedReview(task: ReviewTask, checks: { text: string }[]) {
  return (
    !task.visualDecision &&
    !task.reviewAutomation &&
    !task.feedback &&
    !task.comments?.length &&
    !task.evidence &&
    !task.decision &&
    !task.failureNote &&
    !task.requires?.length &&
    task.acceptance?.length === checks.length &&
    task.acceptance.every((c, i) => !c.done && !c.post && c.text === checks[i].text)
  )
}

export function canRecheck(goal: Goal, task: ReviewTask | undefined) {
  const last = goal.steps.at(-1)
  return !!(
    task &&
    last &&
    goalTransition(goal, 'recheck-delivery') &&
    task.id === last.id &&
    task.job === last.job &&
    task.goal === goal.id &&
    task.repo === goal.repo &&
    task.goalRole === 'Reviewer' &&
    task.goalCycle === goal.cycle &&
    task.source === 'Codex' &&
    task.stage === 'Review' &&
    !task.following &&
    task.outcome === 'completed' &&
    task.base === 1 &&
    !task.side &&
    untouchedReview(
      task,
      acceptanceChecks(goal).map((text) => ({ text })),
    )
  )
}

export function reviewState<T extends ReviewTask>(goal: Goal, tasks: T[]) {
  const step = goal.steps.at(-1)
  if (goal.factoryFlow !== 'automatic-v1' || goal.status !== 'review' || !step)
    return { phase: 'waiting' } as const
  const rows = tasks.filter((t) => t.id === step.id || t.job === step.job)
  const task = rows[0]
  if (!task || task.following) return { phase: 'waiting' } as const
  if (task.reviewAutomation === 'approved' && task.decision === 'Approved')
    return { phase: 'recorded' } as const
  const receipt = verifiedEvidence(goal)
  if (
    rows.length !== 1 ||
    task.repo !== goal.repo ||
    task.goal !== goal.id ||
    task.id !== step.id ||
    task.job !== step.job ||
    task.source !== 'Codex' ||
    task.stage !== 'Review' ||
    task.outcome !== 'completed' ||
    task.base !== 1 ||
    task.goalRole !== 'Reviewer' ||
    !receipt ||
    !untouchedReview(task, receipt.acceptance)
  )
    return { phase: 'manual' } as const
  if (goal.testGuard?.phase === 'held') return { phase: 'inspect', task, receipt } as const
  if (goal.testGuard?.phase === 'watching') return { phase: 'manual' } as const
  if (goal.visualReview) return { phase: 'visual', task, receipt } as const
  return {
    phase: 'ready',
    task,
    receipt: { reviewAutomation: 'approved' as const, ...receipt },
  } as const
}
