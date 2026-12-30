import type { Goal, Step } from '../../shared/loops.ts'
import { acceptanceChecks, gapLine, revisionChecks, type Criterion } from '../../shared/rechecks.ts'
import type { Task } from '../tasks/types.ts'
import { reviewAttempt, validReview, transcriptFor } from './checkAttempts.ts'

type Assignment = { id: number; name: string; task?: Task }
type Review = Assignment & {
  attempt: ReturnType<typeof reviewAttempt>
  cycle: number
  result: Criterion | { state: 'late' }
  briefs: Assignment[]
}
type Trail = {
  number: number
  text: string
  reviews: Review[]
  phase: 'fixed' | 'failed' | 'regressed' | 'missing' | 'late' | 'pending'
}

// The journal owns the receipt. Never infer a handoff by searching a prompt
// for text that could also occur in a user instruction or copied report.
function received(source: Step, step: Step) {
  const record = step.recheck
  if (
    !record ||
    typeof step.prompt !== 'string' ||
    record.reviewJob !== source.job ||
    step.cycle <= source.cycle ||
    !Array.isArray(record.numbers) ||
    !record.numbers.length ||
    !Number.isSafeInteger(record.offset) ||
    record.offset < 1 ||
    step.prompt[record.offset - 1] !== '\n'
  )
    return []
  const gaps = source.criteria!.flatMap((row, i) =>
    row.state === 'pass' ? [] : [{ number: i + 1, line: gapLine(i + 1, row) }],
  )
  if (!record.numbers.every((n, i) => n === gaps[i]?.number)) return []
  const text = gaps
    .slice(0, record.numbers.length)
    .map((g) => g.line)
    .join('\n')
  if (!step.prompt.startsWith(text + '\n', record.offset)) return []
  return record.numbers
}

function phase(reviews: Review[], cycle: number): Trail['phase'] {
  const latest = reviews.at(-1)!
  if (latest.cycle !== cycle || latest.attempt === 'superseded' || latest.attempt === 'held')
    return 'pending'
  switch (latest.result.state) {
    case 'pass':
      return 'fixed'
    case 'fail':
      return reviews.some((r) => r.result.state === 'pass') ? 'regressed' : 'failed'
    case 'late':
      return 'late'
    case 'missing':
      return 'missing'
  }
}

// Resolve only when rendering the exact delivery. Evidence stays out of
// message bodies, full-text search, quotes and future Team delegations.
export function reviewTrail(goal: Goal, tasks: Task[]): Trail[] {
  const checks = acceptanceChecks(goal)
  const history = checks.map(() => [] as Review[])
  const late = revisionChecks(goal)
  function assignment(step: Step): Assignment {
    const task = transcriptFor(goal, step, tasks)
    const linked =
      step.role === 'Reviewer' ||
      (task?.entries[0]?.kind === 'user' && task.entries[0].text === step.prompt)
    return { id: step.id, name: step.agent || step.role, task: linked ? task : undefined }
  }
  let previous: Step | undefined
  for (const step of goal.steps) {
    if (
      previous &&
      step.cycle <= goal.cycle &&
      (step.role === 'Builder' || step.role === 'Tester')
    ) {
      if (goal.steps.some((s) => s !== step && (s.job === step.job || s.id === step.id))) continue
      for (const n of received(previous, step)) {
        history[n - 1]?.at(-1)?.briefs.push(assignment(step))
      }
    }
    if (step.role !== 'Reviewer' || step.outcome !== 'completed' || !step.criteria) continue
    const report = validReview(goal, step)
    if (
      !report ||
      (previous &&
        (step.cycle < previous.cycle ||
          (step.cycle === previous.cycle && reviewAttempt(goal, previous) !== 'superseded')))
    )
      return []
    const attempt = reviewAttempt(goal, step)
    previous = step
    const reviewer = assignment(step)
    for (const [i, row] of report.entries()) {
      const added = late[i - goal.checks.length]
      const receivedLate =
        added?.required && goal.guides?.some((g) => g.index === added.index && g.job === step.job)
      history[i]?.push({
        ...reviewer,
        attempt,
        cycle: step.cycle,
        result: receivedLate ? { state: 'late' } : row,
        briefs: [],
      })
    }
  }
  return history.flatMap((reviews, i) =>
    reviews.some((r) => r.result.state !== 'pass')
      ? [{ number: i + 1, text: checks[i], reviews, phase: phase(reviews, goal.cycle) }]
      : [],
  )
}

// A copied prompt or reused task number cannot claim a review. Both the
// journal reservation and the transcript must name the same assignment.
export function recheckFor(task: Task, goals: Goal[], tasks: Task[]) {
  if (!task.goal || !task.job || task.side || task.source !== 'Codex') return
  const matches = goals.filter((g) => g.repo === task.repo && g.id === task.goal)
  if (matches.length !== 1) return
  const [goal] = matches
  const turns = goal.steps.filter((s) => s.id === task.id || s.job === task.job)
  const step = turns[0]
  if (
    turns.length !== 1 ||
    !step.recheck ||
    step.cycle > goal.cycle ||
    !['Builder', 'Tester', 'Reviewer'].includes(step.role) ||
    step.id !== task.id ||
    step.job !== task.job ||
    transcriptFor(goal, step, tasks) !== task ||
    task.entries[0]?.kind !== 'user' ||
    task.entries[0].text !== step.prompt
  )
    return
  const source = goal.steps
    .slice(0, goal.steps.indexOf(step))
    .findLast((s) => s.role === 'Reviewer' && s.outcome === 'completed' && s.criteria)
  if (!source || !validReview(goal, source)) return
  const numbers = received(source, step)
  if (!numbers.length) return
  const checks = acceptanceChecks(goal, source.cycle)
  const gaps = numbers.map((number) => {
    const row = source.criteria![number - 1]
    return {
      number,
      text: checks[number - 1],
      reason: row.state === 'fail' ? row.evidence : 'Missing evidence',
    }
  })
  return {
    reviewer: source.agent || source.role,
    cycle: source.cycle,
    transcript: transcriptFor(goal, source, tasks),
    gaps,
  }
}
