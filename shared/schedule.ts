import type { RecordItem, ScheduledTicket } from './contracts.ts'

export const intervals = { Hourly: 3_600_000, Daily: 86_400_000, Weekly: 604_800_000 }
type Cadence = keyof typeof intervals

/** Fixed intervals stay anchored to the chosen start even after a delayed tick. */
export function nextOccurrence(anchor: number, cadence: Cadence, now: number) {
  const interval = intervals[cadence]
  const elapsed = Math.max(0, Math.floor((now - anchor) / interval))
  return anchor + (elapsed + 1) * interval
}

export function localMinute(timestamp: number) {
  const date = new Date(timestamp)
  return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function resumeTime(job: RecordItem, now: number) {
  if (job.next && job.next > now) return job.next
  const cadence = job.cadence || 'Daily'
  if (job.next && cadence !== 'Once') return nextOccurrence(job.next, cadence, now)
  const minute = Math.floor(now / 60_000) * 60_000
  return minute + (cadence === 'Once' ? intervals.Hourly : intervals[cadence])
}

export function afterDelivery(job: RecordItem, now: number) {
  if (!job.cadence || !job.next) throw Error('A start time and cadence are required.')
  return job.cadence === 'Once'
    ? { enabled: false, next: undefined }
    : { enabled: true, next: nextOccurrence(job.next, job.cadence, now) }
}

export function occurrence(job: RecordItem, queuedAt: number) {
  const { id, cadence, next: due } = job
  if (!cadence || !due || queuedAt < due) throw Error('Schedule is not due.')
  const skipped = cadence === 'Once' ? 0 : Math.floor((queuedAt - due) / intervals[cadence])
  return { id, trigger: 'schedule' as const, due, queuedAt, cadence, skipped }
}

// Replay only receipts for the exact occurrence. Older tickets had no origin,
// so they can still be queued but cannot advance a newly created schedule.
export function applyDeliveries(records: RecordItem[], tickets: ScheduledTicket[]) {
  const changes = new Map<string, RecordItem>()
  const jobs = new Map(records.filter((r) => r.kind === 'Automations').map((r) => [r.id, r]))
  for (const ticket of tickets) {
    const run = ticket.automation
    if (!run) continue
    const job = changes.get(run.id) ?? jobs.get(run.id)
    if (
      !job?.enabled ||
      job.next !== run.due ||
      job.cadence !== run.cadence ||
      job.repo !== ticket.repo ||
      job.body !== ticket.playbook
    )
      continue
    changes.set(run.id, { ...job, ...afterDelivery(job, run.queuedAt) })
  }
  return changes.size
    ? records.map((r) => (r.kind === 'Automations' ? (changes.get(r.id) ?? r) : r))
    : records
}
