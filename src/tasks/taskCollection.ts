import type { Goal } from '../../shared/loops.ts'
import { acceptanceChecks } from '../../shared/rechecks.ts'
import type { Task } from './types.ts'

type Clock = { phase: 'idle' } | { phase: 'sleeping'; until: number } | { phase: 'ticking' }

export function taskClock(rows: Task[], now: number): Clock {
  let until = Infinity
  for (const task of rows) {
    if (task.snooze && task.snooze > now) until = Math.min(until, task.snooze)
    if (
      !task.paused &&
      task.outcome !== 'paused' &&
      task.stage !== 'Queued' &&
      task.stage !== 'Done' &&
      task.stage !== 'Review' &&
      (task.source !== 'Transcript' || task.following)
    )
      return { phase: 'ticking' }
  }
  return Number.isFinite(until) ? { phase: 'sleeping', until } : { phase: 'idle' }
}

// A queued tick can still run after the last session was paused.
export function tickTasks(rows: Task[], advance: (task: Task) => Task) {
  let next = rows
  for (let i = 0; i < rows.length; i++) {
    const task = advance(rows[i])
    if (task === rows[i]) continue
    if (next === rows) next = rows.slice()
    next[i] = task
  }
  return next
}

// Evaluate the current row after the journal drains. The operator may have
// added acceptance criteria or comments while the runner was working.
export function standaloneSession(t: Task) {
  return (
    t.source === 'Codex' &&
    !!t.job &&
    !t.goal &&
    !t.handoff &&
    !t.side &&
    !t.automation &&
    !t.report &&
    !t.requires?.length &&
    !t.replaces &&
    !t.decision &&
    !t.reviewAutomation &&
    !t.repairProof &&
    !t.visualDecision &&
    !t.acceptance?.length &&
    !t.comments?.length &&
    !t.evidence &&
    !t.feedback &&
    !t.failureNote
  )
}

export function patchTask(
  rows: Task[],
  id: number,
  patch: Partial<Task>,
  job?: string,
  completion?: import('./eventReader.ts').SessionCompletion,
) {
  const index = rows.findIndex((t) => t.id === id)
  if (index < 0) return rows
  const task = rows[index]
  if (job && (task.job !== job || !task.following)) return rows
  if ((Object.keys(patch) as (keyof Task)[]).every((key) => task[key] === patch[key])) return rows
  const next = rows.slice()
  next[index] = { ...task, ...patch }
  const finished = next[index]
  if (
    job &&
    completion &&
    patch.stage === 'Review' &&
    patch.following === false &&
    patch.outcome === 'completed' &&
    standaloneSession(finished) &&
    finished.access === (completion === 'answered' ? 'read-only' : 'workspace-write') &&
    !finished.browser &&
    !finished.plan?.some((s) => s.status !== 'completed')
  ) {
    const turn = finished.entries.slice(finished.base ?? 0)
    // Earlier failed probes remain in the transcript. A fresh, successful review
    // can clear them only after the service verifies the required reruns.
    const reviewed = completion === 'checked' && turn.at(-1)?.sessionReview === 'passed'
    const reviewStart = reviewed ? turn.findLastIndex((e) => e.sessionReview === 'reviewing') : -1
    const last = reviewed ? turn.at(-2) : turn.at(-1)
    if (
      (completion === 'answered' || reviewStart >= 0) &&
      last?.kind === 'assistant' &&
      last.text.trim() &&
      !last.streaming &&
      !turn.some(
        (e, index) =>
          e.verificationGap ||
          (index >= reviewStart && e.toolState === 'output-error') ||
          e.teamUpdate?.kind === 'blocker' ||
          (completion === 'answered' && e.kind === 'diff'),
      )
    )
      finished.stage = 'Done'
  }
  if (task.decision === 'Approved' && next[index].decision !== 'Approved')
    next[index].visualDecision = undefined
  if (task.reviewAutomation === 'approved' && next[index].decision !== 'Approved')
    next[index].reviewAutomation = 'reopened'
  return next
}

function changed(before: Task, after: Task) {
  const replaying = after.source === 'Codex' && after.following
  function durable(key: keyof Task) {
    return (
      key !== 'seconds' &&
      key !== 'lastEvent' &&
      key !== 'startedJob' &&
      !(replaying && (key === 'entries' || key === 'stage' || key === 'plan'))
    )
  }
  for (const key of Object.keys(after) as (keyof Task)[])
    if (durable(key) && before[key] !== after[key]) return true
  for (const key of Object.keys(before) as (keyof Task)[])
    if (durable(key) && !(key in after) && before[key] !== undefined) return true
  return false
}

// Compare in saved order. Imported snapshots never belong to the workspace.
// The journal replays live output, but a terminal transition saves the full row.
export function needsTaskSave(before: Task[], after: Task[]) {
  if (before === after) return false
  let index = 0
  for (const row of after) {
    if (row.source === 'Transcript') continue
    while (before[index]?.source === 'Transcript') index++
    const old = before[index++]
    if (old !== row && (!old || old.id !== row.id || changed(old, row))) return true
  }
  while (before[index]?.source === 'Transcript') index++
  return index !== before.length
}

// While a Builder is waiting there is no next session yet. Its predecessor
// already handed off and must not appear as a separate delivery to approve.
export function handoffJobs(goals: Goal[]) {
  const jobs = new Map<string, string>()
  for (const goal of goals) {
    const pending = goal.status === 'paused' && !!goal.proposal
    const declined = goal.status === 'stopped' && goal.decisions?.at(-1)?.action === 'rejected'
    const turns =
      pending || declined || goal.steps.at(-1)?.blockerId ? goal.steps : goal.steps.slice(0, -1)
    for (const step of turns) jobs.set(step.job, goal.id)
  }
  return jobs
}

// Only retire a cancelled session once the same assignment has a replacement.
// A stopped goal, a separate follow-up or operator work still needs attention.
export function replacedTurns(goals: Goal[]) {
  const replaced = new Map<string, (task: Task) => boolean>()
  const seen = new Set<string>()
  for (const goal of goals) {
    for (const [index, step] of goal.steps.entries()) {
      if (seen.has(step.job)) {
        replaced.delete(step.job)
        continue
      }
      seen.add(step.job)
      const next = goal.steps[index + 1]
      if (
        step.cancellation !== 'cancelled' ||
        step.outcome !== 'stopped' ||
        step.slot === undefined ||
        !next ||
        next.role !== step.role ||
        next.cycle !== step.cycle ||
        next.slot !== step.slot ||
        next.id === step.id ||
        next.job === step.job
      )
        continue
      const checks = acceptanceChecks(goal, step.cycle, index)
      replaced.set(
        step.job,
        (t) =>
          t.source === 'Codex' &&
          t.id === step.id &&
          t.job === step.job &&
          t.repo === goal.repo &&
          t.goal === goal.id &&
          t.goalRole === step.role &&
          t.goalCycle === step.cycle &&
          t.outcome === 'stopped' &&
          !t.side &&
          !t.comments?.length &&
          !t.feedback &&
          !t.evidence &&
          !t.failureNote &&
          !t.snooze &&
          t.acceptance?.length === checks.length &&
          t.acceptance.every((c, i) => !c.done && !c.post && c.text === checks[i]),
      )
    }
  }
  return (t: Task) => !!t.job && !!replaced.get(t.job)?.(t)
}
