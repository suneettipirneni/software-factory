import type { Task } from './types.ts'
import { patchTask } from './taskCollection.ts'

export type SessionCommand = 'pause' | 'resume' | 'stop'

// A pause is acknowledged by the original journal. Resume admits a new
// journal on the same session. Never infer either from a missing connection.
export function sessionControl(task: Task) {
  if (task.source !== 'Codex' || !task.job || task.stage === 'Done' || task.stage === 'Queued')
    return 'unavailable'
  const interactive =
    !task.goal &&
    !task.side &&
    !task.handoff &&
    !task.automation &&
    !task.investigation &&
    !task.delegation &&
    !task.dispatchId
  if (task.following) return interactive && task.startedJob === task.job ? 'running' : 'stop-only'
  if (interactive && task.outcome === 'paused' && task.resumable) return 'paused'
  return 'unavailable'
}

export function acceptsCommand(task: Task, action: SessionCommand) {
  const state = sessionControl(task)
  if (action === 'resume') return state === 'paused'
  if (action === 'pause') return state === 'running'
  return state !== 'unavailable'
}

export type ResumeReceipt = { id: string; task: Task }

export function resumedTasks(
  rows: Task[],
  paused: Task,
  receipt: ResumeReceipt,
  source: 'manual' | 'desktop' = 'manual',
) {
  const previous = rows.find((row) => row.id === paused.id)
  const { task, id } = receipt
  if (
    !previous ||
    previous.job !== paused.job ||
    previous.repo !== paused.repo ||
    previous.source !== 'Codex'
  )
    return rows
  // macOS may restore a retained renderer before the original terminal
  // journal drains. Only the server's exact successor can replace that job.
  if (source === 'desktop') {
    if (
      previous.pauseReason === 'manual' ||
      (!previous.following &&
        (previous.outcome !== 'paused' || previous.pauseReason !== 'shutdown'))
    )
      return rows
  } else if (!acceptsCommand(previous, 'resume')) return rows
  if (
    !id ||
    id === paused.job ||
    task?.job !== id ||
    task.resumedFrom !== paused.job ||
    task.id !== paused.id ||
    task.repo !== paused.repo ||
    task.source !== 'Codex' ||
    !task.following ||
    task.outcome !== 'running' ||
    !Array.isArray(task.entries) ||
    task.base !== task.entries.length
  )
    return rows
  // Only the turn belongs to the receipt. Keep concurrent title, folder,
  // pinned, comment, criteria and other operator edits on the current row.
  return patchTask(rows, paused.id, {
    job: id,
    resumedFrom: paused.job,
    stage: task.stage,
    outcome: task.outcome,
    entries: task.entries,
    base: task.base,
    following: true,
    resumable: false,
    paused: false,
    pauseReason: undefined,
    startedJob: undefined,
    steerableJob: undefined,
    lastEvent: task.lastEvent,
    startedAt: task.startedAt,
    browser: task.browser,
  })
}

export function reconcileSessions(rows: Task[], admissions: Task[]) {
  let next = rows
  for (const task of admissions) {
    if (!task.resumedFrom || !task.job) continue
    const prior = rows.find(
      (row) => row.id === task.id && row.repo === task.repo && row.job === task.resumedFrom,
    )
    if (prior) next = resumedTasks(next, prior, { id: task.job, task }, 'desktop')
  }
  return next
}
