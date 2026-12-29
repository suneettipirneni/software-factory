import {
  waitingQuestion,
  questionStatus,
  goalPhase,
  goalProgress,
  type Goal,
  type GoalPhase,
} from '../../shared/loops.ts'
import type { TeamUpdate } from '../../shared/teamUpdate.ts'
import type { Task } from '../tasks/types.ts'
import { turns } from '../../shared/pipelines.ts'
import { acceptanceChecks, latestReview, pendingSuites } from '../../shared/rechecks.ts'

const labels: Record<GoalPhase, string> = {
  ready: 'Preparing',
  working: 'Working',
  approval: 'Builder approval needed',
  pausing: 'Pausing',
  paused: 'Paused',
  blocked: 'Blocked',
  recovering: 'Recovering',
  stopped: 'Stopped',
  exhausted: 'Needs changes',
  review: 'Ready for review',
}

export function deliveryUpdate(goal: Goal, tasks: Task[], notes: Map<string, TeamUpdate>) {
  const turnsByJob = new Map(
    tasks
      .filter((t) => !t.side && t.repo === goal.repo && t.goal === goal.id && t.job)
      .map((t) => [t.job, t]),
  )
  const handoffs = goal.steps.map((step, index) => {
    const previous = goal.steps[index - 1]
    const message = notes.get(step.job)
    const matched = turnsByJob.get(step.job)
    const current = matched?.id === step.id && matched.source === 'Codex' ? matched : undefined
    const author = step.agent || step.role
    return {
      job: step.job,
      cycle: step.cycle,
      from: previous?.blockerId ? 'You' : previous?.agent || previous?.role || 'You',
      author,
      task: current,
      note:
        current &&
        message?.job === step.job &&
        message.author === author &&
        message.source === step.id &&
        message.repo === goal.repo
          ? message
          : undefined,
      outcome:
        questionStatus(goal, step) ||
        step.verification?.state ||
        step.outcome ||
        current?.stage ||
        'Starting',
    }
  })
  const last = goal.steps.at(-1)
  const task = handoffs.at(-1)?.task
  const phase = goalPhase(goal)
  const decision = phase === 'review' ? task?.decision : undefined
  const status = decision || labels[phase]
  const { completed, checked, testers } = goalProgress(goal)
  const review = latestReview(goal)
  const criteria =
    review?.criteria &&
    review.criteria.length === acceptanceChecks(goal, review.cycle).length &&
    review.criteria.length
      ? {
          cycle: review.cycle,
          total: review.criteria.length,
          gaps: review.criteria.flatMap((result, i) => (result.state === 'pass' ? [] : [i + 1])),
        }
      : undefined
  const total = turns(goal.budget, goal.pipeline)
  const agent = goal.proposal?.agent ?? last?.agent ?? last?.role ?? goal.next
  const label = waitingQuestion(goal)
    ? 'Answer needed'
    : phase === 'working'
      ? agent + ' working'
      : status
  const detail =
    phase === 'approval'
      ? agent +
        (goal.proposal!.access === 'workspace-write'
          ? ' can edit this checkout after approval'
          : ' will have read-only access')
      : decision
        ? 'Operator decision · ' + decision
        : goal.note
  return {
    goal: goal.id,
    handoffs,
    title: goal.title,
    label,
    detail,
    phase,
    task,
    completed,
    total,
    checked,
    testers,
    criteria,
    reruns: pendingSuites(goal).length,
    cycle: goal.cycle,
  }
}
