import { canRecheck, outputHold } from '../../shared/automaticReview.ts'
import { goalPhase, goalProgress, type Goal } from '../../shared/loops.ts'
import type { Task } from '../tasks/types.ts'
import { transcriptFor } from './checkAttempts.ts'

// The action belongs to today's pending decision. Its receipt stays on the
// original message even as the next assignments replace the current Reviewer.
export function threadRecheck(goal: Goal, job: string, tasks: Task[], pending: boolean) {
  const retry = goal.verificationRetry
  const step = goal.steps.find((s) => s.job === job)
  if (
    !step ||
    step.role !== 'Reviewer' ||
    step.outcome !== 'completed' ||
    goal.steps.some((s) => s !== step && (s.id === step.id || s.job === job))
  )
    return
  const original = transcriptFor(goal, step, tasks)
  if (!original) return
  if (!retry) {
    const hold = outputHold(goal)
    if (pending && hold && canRecheck(goal, original))
      return { phase: 'offer', note: hold.note } as const
    return
  }
  if (retry.job !== job || retry.cycle !== step.cycle || goal.cycle < retry.cycle) return
  const last = goal.steps.at(-1)!
  const phase = goalPhase(goal)
  if (phase === 'review') {
    if (
      last === step ||
      last.role !== 'Reviewer' ||
      last.outcome !== 'completed' ||
      last.cycle !== goal.cycle ||
      goal.steps.some((s) => s !== last && (s.id === last.id || s.job === last.job))
    )
      return
    const task = transcriptFor(goal, last, tasks)
    if (!task || task.following || task.outcome !== 'completed')
      return { phase: 'syncing', note: 'Updating review' } as const
    return {
      phase: 'review',
      task,
      note: task.decision === 'Approved' ? 'Approved locally' : task.decision || 'Review ready',
    } as const
  }
  if (phase === 'working' || phase === 'ready') {
    const { checked, testers } = goalProgress(goal)
    const who = phase === 'working' ? last.agent || last.role : goal.next
    return {
      phase: 'active',
      note: who + ' · ' + checked + '/' + testers + ' Tester checks passed',
    } as const
  }
  const note = {
    paused: 'Paused',
    pausing: 'Pausing',
    approval: 'Builder approval needed',
    blocked: 'Blocked',
    recovering: 'Recovering',
    exhausted: 'Cycle limit reached',
    stopped: 'Stopped',
  }[phase]
  return { phase: 'held', note } as const
}
