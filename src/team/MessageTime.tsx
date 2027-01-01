import { useMemo } from 'react'

export function MessageTime({ timestamp }: { timestamp: Date }) {
  const instant = timestamp.getTime()
  const today = timestamp.toDateString() === new Date().toDateString()
  const offset = timestamp.getTimezoneOffset()
  // Callers construct a new Date on each render. Format the instant again
  // only when its local presentation changes (including across midnight).
  const display = useMemo(() => {
    if (!Number.isFinite(instant)) return
    const date = new Date(instant)
    return {
      title: date.toLocaleString(),
      iso: date.toISOString(),
      label: date.toLocaleString([], {
        ...(today ? {} : { month: 'short', day: 'numeric' }),
        hour: 'numeric',
        minute: '2-digit',
      }),
    }
  }, [instant, today, offset])
  return (
    <time title={display?.title} dateTime={display?.iso}>
      {display?.label ?? 'Time unavailable'}
    </time>
  )
}
