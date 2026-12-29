import { CalendarClock, Clock3 } from 'lucide-react'
import { intervals } from '../../shared/schedule'
import type { RecordItem } from './library'

const time = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
export function SchedulePreview({ item }: { item: RecordItem }) {
  if (!item.enabled || !item.next || !item.cadence)
    return <p className="text-muted-foreground">Schedule off</p>
  const interval = item.cadence === 'Once' ? undefined : intervals[item.cadence]
  const next = item.next
  const times = interval ? [next, next + interval, next + 2 * interval] : [next]
  return (
    <div className="resource-calendar">
      <strong>
        <CalendarClock /> Upcoming runs
      </strong>
      {times.map((t) => (
        <time key={t} dateTime={new Date(t).toISOString()}>
          <Clock3 />
          {time.format(t)}
        </time>
      ))}
      <small>
        {time.resolvedOptions().timeZone} ·{' '}
        {interval
          ? interval === intervals.Hourly
            ? 'Every hour'
            : 'Every ' + interval / 3600000 + ' hours'
          : 'One-time run'}
      </small>
    </div>
  )
}
