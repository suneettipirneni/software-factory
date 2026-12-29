import type { Task } from './types'
export function outcome(t: Task) {
  if (t.stage === 'Done') return t.decision || 'Completed'
  if (t.outcome && ['failed', 'stopped', 'interrupted'].includes(t.outcome))
    return t.outcome[0].toUpperCase() + t.outcome.slice(1)
  if (t.stage === 'Review') return t.decision || 'In review'
  if (t.paused && t.stage !== 'Queued') return 'Paused'
  return t.stage
}

export function duration(seconds: number) {
  return seconds
    ? Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's'
    : '—'
}
