import { simulationInterval } from './activity'
import { reply } from './data'
import type { Stage, Task } from './types'
const nextStage: Partial<Record<Stage, Stage>> = {
  Queued: 'Planning',
  Planning: 'Building',
  Building: 'Testing',
  Testing: 'Review',
}
export const reports: Partial<Record<Stage, string>> = {
  Planning: 'Reviewing the request and identifying the affected files.',
  Building: 'The plan is ready. Moving on to implementation.',
  Testing: 'The implementation pass is complete. Starting verification.',
  Review: 'The simulated run is ready for review.',
}
export function progress(task: Task): Task {
  if (
    task.paused ||
    task.outcome === 'paused' ||
    task.stage === 'Queued' ||
    task.stage === 'Done' ||
    task.stage === 'Review' ||
    (task.source === 'Transcript' && !task.following)
  )
    return task
  const seconds = task.seconds + 1
  const stage = nextStage[task.stage]
  const interval = simulationInterval(task)
  if (task.id === 142 && task.stage === 'Building' && (seconds === 288 || seconds === 324)) {
    const detail =
      seconds === 288
        ? 'Google provider configuration passed.'
        : 'GitHub provider configuration passed.'
    return {
      ...task,
      seconds,
      checks: seconds === 288 ? 2 : 3,
      entries: [...task.entries, { kind: 'tool', text: 'Run  pnpm test -- auth', detail }],
    }
  }
  if (task.source === 'Codex' || task.source === 'Transcript' || !stage || seconds % interval !== 0)
    return { ...task, seconds }
  return { ...task, seconds, stage, entries: [...task.entries, reply(reports[stage]!)] }
}
