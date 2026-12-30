import type { Goal } from '../../shared/loops.ts'
import type { Task } from '../tasks/types.ts'
import { transcriptFor } from '../team/checkAttempts.ts'

export function turnArtifacts(task: Task) {
  if (task.source !== 'Codex' || !task.job || task.side) return []
  const seen = new Set<string>()
  return task.entries.slice(task.base ?? 0).flatMap(({ artifact: file }) => {
    if (!file || file.job !== task.job || seen.has(file.id)) return []
    seen.add(file.id)
    return [{ file, source: task }]
  })
}

// Never fill a missing cycle with the last successful run. Repeated filenames
// in different sessions are independent snapshots.
export function cycleArtifacts(goal: Goal, cycle: number, tasks: Task[]) {
  if (!Number.isSafeInteger(cycle) || cycle < 1 || cycle > goal.cycle) return []
  return goal.steps.flatMap((step) => {
    if (
      step.cycle !== cycle ||
      goal.steps.some((other) => other !== step && (other.id === step.id || other.job === step.job))
    )
      return []
    const task = transcriptFor(goal, step, tasks)
    return task ? turnArtifacts(task) : []
  })
}
