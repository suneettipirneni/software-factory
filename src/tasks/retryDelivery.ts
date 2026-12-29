import type { Task } from './types.ts'

export function canRetry(task: Task) {
  return (
    !!task.report &&
    task.source === 'Codex' &&
    !task.following &&
    task.stage === 'Review' &&
    (task.outcome === 'failed' || task.outcome === 'stopped' || task.outcome === 'interrupted')
  )
}

// Retain the original journal and its review record. Only pending work moves to
// the replacement. Already launched sessions must keep their historical inputs.
export function queueRetry(tasks: Task[], failed: Task, replacement: Task): Task[] {
  if (!canRetry(failed) || tasks.some((t) => t.replaces === failed.id)) return tasks
  return [
    replacement,
    ...tasks.map((t): Task => {
      if (t.id === failed.id) return { ...t, stage: 'Done', decision: 'Requeued' }
      if (t.stage !== 'Queued' || !t.requires?.includes(failed.id)) return t
      return { ...t, requires: t.requires.map((id) => (id === failed.id ? replacement.id : id)) }
    }),
  ]
}
