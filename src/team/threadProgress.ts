import { goalPhase, goalProgress, type Goal } from '../../shared/loops.ts'
import { acceptanceChecks } from '../../shared/rechecks.ts'
import { stageResult } from '../goals/handoffResult.ts'
import type { Task } from '../tasks/types.ts'
import { goalThread } from './builderMessages.ts'
import { transcriptFor, validReview, reviewAttempt } from './checkAttempts.ts'

// Keep the thread summary separate from posts and quoted context. Only
// expose transcript links that match the current checkout and assignment.
export function threadProgress(goals: Goal[], repo: string, root: string, tasks: Task[]) {
  const matches = goals.filter((g) => g.repo === repo && goalThread(g) === root)
  if (matches.length !== 1) return
  const goal = matches[0]
  const phase = goalPhase(goal)
  const latest = goal.steps.at(-1)
  const rows = goal.steps.filter((s) => s.cycle === goal.cycle)
  const assignments = rows.map((step, index) => {
    const task = transcriptFor(goal, step, tasks)
    const live = phase === 'working' && step === latest && !step.outcome
    const result = stageResult(step, rows[index + 1])
    return { step, task, live, result }
  })
  const builder = assignments.findLast((a) => a.step.role === 'Builder')
  const milestones = builder?.live ? builder.task?.plan : builder?.step.milestones
  const checks = acceptanceChecks(goal)
  const report =
    latest?.role === 'Reviewer' &&
    latest.cycle === goal.cycle &&
    latest.outcome === 'completed' &&
    reviewAttempt(goal, latest) !== 'held' &&
    !latest.blockerId &&
    !latest.cancellation &&
    !latest.proofRetry &&
    latest.job !== goal.verificationRetry?.job
      ? validReview(goal, latest)
      : undefined
  const decision = phase === 'review' && report ? assignments.at(-1)?.task?.decision : undefined
  return {
    goal,
    phase,
    decision,
    assignments,
    milestones,
    checks,
    report,
    progress: goalProgress(goal),
  } as const
}
