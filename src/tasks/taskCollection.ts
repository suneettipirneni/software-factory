import type { Goal } from '../../shared/loops.ts'
import type { Task } from './types.ts'

type Clock = { phase: 'idle' } | { phase: 'sleeping'; until: number } | { phase: 'ticking' }

export function taskClock(rows: Task[], now: number): Clock {
  let until = Infinity
  for (const task of rows) {
    if (task.snooze && task.snooze > now) until = Math.min(until, task.snooze)
    if (
      !task.paused &&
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

export function patchTask(rows: Task[], id: number, patch: Partial<Task>, job?: string) {
  const index = rows.findIndex((t) => t.id === id)
  if (index < 0) return rows
  const task = rows[index]
  if (job && (task.job !== job || !task.following)) return rows
  if ((Object.keys(patch) as (keyof Task)[]).every((key) => task[key] === patch[key])) return rows
  const next = rows.slice()
  next[index] = { ...task, ...patch }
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
