import type { ScheduledTicket } from '../../shared/contracts'
import type { Task } from './types'

export function importScheduled(tasks: Task[], rows: ScheduledTicket[]) {
  const known = new Set(tasks.map((t) => t.id))
  const fresh: Task[] = []
  for (const { prompt, ...row } of rows) {
    if (known.has(row.id)) continue
    known.add(row.id)
    fresh.push({
      ...row,
      branch: row.repo,
      stage: 'Queued',
      agent: 'Codex',
      source: 'Local',
      paused: true,
      seconds: 0,
      instructions: '',
      entries: [{ kind: 'user', text: prompt }],
    })
  }
  return fresh.length ? [...fresh.reverse(), ...tasks] : tasks
}
