import { handoffResult } from '../goals/handoffResult.ts'
import { cycleReturn } from '../goals/cycleReturn.ts'
import { parseIntent } from '../../shared/intent.ts'
import { stepEvidence } from './handoffView.ts'
import { assignmentOrigin } from '../goals/assignment.ts'
import { retryTrace, teamGoalNote } from './retryTrace.ts'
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
import { acceptanceChecks, latestReview } from '../../shared/rechecks.ts'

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
  const turnsByJob = new Map<string, Task | undefined>()
  const ids = new Set<number>()
  const duplicates = new Set<number>()
  for (const task of tasks) {
    if (task.side || task.repo !== goal.repo || task.goal !== goal.id || !task.job) continue
    if (ids.has(task.id)) duplicates.add(task.id)
    ids.add(task.id)
    turnsByJob.set(task.job, turnsByJob.has(task.job) ? undefined : task)
  }
  const handoffs = goal.steps.map((step, index) => {
    const origin = assignmentOrigin(goal, index)
    const message = notes.get(step.job)
    const matched = turnsByJob.get(step.job)
    const current =
      matched?.id === step.id &&
      !duplicates.has(step.id) &&
      matched.source === 'Codex' &&
      (!matched.goalRole || matched.goalRole === step.role) &&
      (matched.goalCycle === undefined || matched.goalCycle === step.cycle) &&
      (!matched.profile || matched.profile === (step.agent || step.role))
        ? matched
        : undefined
    const author = step.agent || step.role
    return {
      duty: step.duty,
      job: step.job,
      role: step.role,
      evidence: stepEvidence(step),
      cycle: step.cycle,
      from: origin.from,
      origin: origin.kind,
      route: cycleReturn(goal.steps[index - 1], step.cycle, origin.kind),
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
        handoffResult(step, goal.steps[index + 1])?.label ||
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
  const retries = retryTrace(goal)
  const total = goal.budget === null ? undefined : turns(goal.budget, goal.pipeline)
  const agent = goal.proposal?.agent ?? last?.agent ?? last?.role ?? goal.next
  const label = waitingQuestion(goal)
    ? 'Answer needed'
    : phase === 'working'
      ? agent + ' working'
      : status
  const plan =
    goal.factoryFlow && phase === 'approval'
      ? parseIntent(goal.steps.findLast((s) => s.role === 'Lead')?.summary)
      : undefined
  const detail =
    phase === 'approval'
      ? (plan?.phase === 'ready'
          ? 'Plan · ' + plan.tasks.length + (plan.tasks.length === 1 ? ' step' : ' steps') + ' · '
          : '') +
        agent +
        (goal.proposal!.access === 'workspace-write'
          ? ' can edit this checkout after approval'
          : ' will have read-only access')
      : decision
        ? task?.reviewAutomation === 'approved'
          ? 'Automatically approved locally'
          : 'Operator decision · ' + decision
        : teamGoalNote(goal)
  return {
    goal: goal.id,
    handoffs,
    originalChecks: goal.checks,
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
    retries,
    cleared: retries.reduce((sum, row) => (row.phase === 'cleared' ? sum + row.count : sum), 0),
    reruns: retries.reduce((sum, row) => (row.phase === 'required' ? sum + row.count : sum), 0),
    cycle: goal.cycle,
  }
}
