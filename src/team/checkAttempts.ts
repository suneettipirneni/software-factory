import type { Goal, GoalGuide, Step } from '../../shared/loops.ts'
import { acceptanceChecks, revisionChecks, type Criterion } from '../../shared/rechecks.ts'
import type { Task } from '../tasks/types.ts'

export type CheckRef = Pick<GoalGuide, 'index' | 'receipt' | 'job'> & { goal: string }
// A verification retry is the only legal second completed review of a cycle.
// Keep its predecessor accessible without treating either report as current
// while the checkout is on hold.
export function reviewAttempt(goal: Goal, step: Step) {
  const retry = goal.verificationRetry
  if (retry && retry.cycle === step.cycle && retry.job === step.job) return 'superseded'
  if (goal.status === 'review' && goal.outputGuard?.phase === 'held' && goal.steps.at(-1) === step)
    return 'held'
  if (
    retry?.cycle === step.cycle &&
    goal.steps
      .slice(0, goal.steps.indexOf(step))
      .some((s) => s.job === retry.job && s.cycle === step.cycle && s.role === 'Reviewer')
  )
    return 'recheck'
  return 'ordinary'
}

export function reviewTitle(goal: Goal, step: Step) {
  const title = 'Cycle ' + step.cycle
  const attempt = reviewAttempt(goal, step)
  return attempt === 'ordinary'
    ? title
    : title + ' · ' + { superseded: 'Superseded', recheck: 'Recheck', held: 'On hold' }[attempt]
}
export type CheckAttempt = {
  attempt: ReturnType<typeof reviewAttempt>
  cycle: number
  id: number
  reviewer: string
  result: Criterion | { state: 'late' }
  transcript?: Task
}

export function validReview(goal: Goal, step: Step) {
  const criteria = step.criteria
  if (
    step.role !== 'Reviewer' ||
    step.outcome !== 'completed' ||
    step.cycle > goal.cycle ||
    !Array.isArray(criteria) ||
    !criteria.length ||
    criteria.length !== acceptanceChecks(goal, step.cycle).length ||
    goal.steps.some((s) => s !== step && (s.id === step.id || s.job === step.job))
  )
    return
  if (
    criteria.every(
      (c) =>
        c?.state === 'missing' ||
        ((c?.state === 'pass' || c?.state === 'fail') &&
          typeof c.evidence === 'string' &&
          c.evidence.trim() &&
          c.evidence.length <= 300),
    )
  )
    return criteria
}

export function transcriptFor(goal: Goal, step: Step, tasks: Task[]) {
  const matches = tasks.filter((t) => t.id === step.id || t.job === step.job)
  const task = matches[0]
  if (
    matches.length !== 1 ||
    task.id !== step.id ||
    task.job !== step.job ||
    task.source !== 'Codex' ||
    task.side ||
    task.repo !== goal.repo ||
    task.goal !== goal.id ||
    task.goalRole !== step.role ||
    task.goalCycle !== step.cycle
  )
    return
  return task
}

// Resolve evidence against the current checkpoint at display time. Neither
// reports nor transcripts are part of the Team message or its quoted text.
export function checkHistory(
  goals: Goal[],
  repo: string,
  ref: CheckRef,
  text: string,
  tasks: Task[],
): CheckAttempt[] {
  const matches = goals.filter((g) => g.id === ref.goal && g.repo === repo)
  if (matches.length !== 1) return []
  const [goal] = matches
  const guides = goal.guides?.filter((r) => r.index === ref.index || r.receipt === ref.receipt)
  if (guides?.length !== 1) return []
  const [guide] = guides
  if (
    guide.job !== ref.job ||
    guide.index !== ref.index ||
    guide.receipt !== ref.receipt ||
    goal.feedback[ref.index] !== text
  )
    return []
  const source = goal.steps.findIndex((s) => s.job === ref.job)
  if (source < 0 || goal.steps.some((s, i) => i !== source && s.job === ref.job)) return []
  const offset = revisionChecks(goal).findIndex((c) => c.index === guide.index)
  if (offset < 0) return []
  const history: CheckAttempt[] = []
  for (const step of goal.steps.slice(source)) {
    if (step.job === guide.job && guide.revision) continue
    const result = validReview(goal, step)?.[goal.checks.length + offset]
    if (!result) continue
    history.push({
      attempt: reviewAttempt(goal, step),
      cycle: step.cycle,
      id: step.id,
      reviewer: step.agent || step.role,
      result: step.job === guide.job ? { state: 'late' } : result,
      transcript: transcriptFor(goal, step, tasks),
    })
  }
  return history.reverse()
}

export function reviewNarrative(text: string) {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^(CHECK [1-9]\d* (PASS|FAIL) .+|VERDICT: (PASS|REVISE))$/.test(line.trim()))
    .join('\n')
    .trim()
}
