import type { Task } from '../tasks/types.ts'
import { outcome } from '../tasks/display.ts'

export type RunPhase = 'Queued' | 'Running' | 'Needs review' | 'Attention' | 'Finished' | 'Skipped'
export function runState(task: Task): { phase: RunPhase; label: string } {
  if (scheduleAction(task) === 'restore') return { phase: 'Skipped', label: 'Skipped' }
  if (task.stage === 'Queued') return { phase: 'Queued', label: 'Queued' }
  if (task.following || task.outcome === 'running') return { phase: 'Running', label: task.stage }
  if (task.decision === 'Requeued') return { phase: 'Finished', label: task.decision }
  if (task.outcome === 'failed' || task.outcome === 'stopped' || task.outcome === 'interrupted')
    return { phase: 'Attention', label: task.outcome[0].toUpperCase() + task.outcome.slice(1) }
  if (task.decision === 'Changes requested') return { phase: 'Attention', label: task.decision }
  if (task.stage === 'Review' && !task.decision)
    return { phase: 'Needs review', label: 'Needs review' }
  return { phase: 'Finished', label: outcome(task) }
}
export function runTime(task: Task) {
  return task.automation?.trigger === 'schedule' ? task.automation.queuedAt : (task.createdAt ?? 0)
}
export function automationHistory(tasks: Task[], repo: string) {
  return tasks
    .filter(
      (t) => t.automation && t.repo === repo && t.source !== 'Demo' && t.source !== 'Transcript',
    )
    .sort((a, b) => runTime(b) - runTime(a))
    .map((task) => ({ task, ...runState(task) }))
}

export type ScheduleAction = 'skip' | 'restore'

export function scheduleAction(t: Task): ScheduleAction | undefined {
  if (!t.automation || t.source !== 'Local' || t.job || t.following || t.report) return
  if (t.stage === 'Queued') return 'skip'
  if (t.stage === 'Done' && t.decision === 'Skipped') return 'restore'
}

// Keep the ticket and launch key stable. Reloading a skipped occurrence must
// never turn it back into a fresh queue entry or move the schedule's clock.
export function changeOccurrence(tasks: Task[], selected: Task, action: ScheduleAction) {
  const index = tasks.indexOf(selected)
  if (index === -1 || scheduleAction(selected) !== action) return tasks
  const updated = tasks.slice()
  updated[index] =
    action === 'skip'
      ? { ...selected, stage: 'Done', decision: 'Skipped' }
      : { ...selected, stage: 'Queued', decision: undefined }
  return updated
}
