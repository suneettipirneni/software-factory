export function MessageTime({ timestamp }: { timestamp: Date }) {
  return (
    <time
      title={Number.isFinite(timestamp.getTime()) ? timestamp.toLocaleString() : undefined}
      dateTime={timestamp.toJSON() ?? undefined}
    >
      {!Number.isFinite(timestamp.getTime())
        ? 'Time unavailable'
        : timestamp.toLocaleString([], {
            ...(timestamp.toDateString() === new Date().toDateString()
              ? {}
              : { month: 'short', day: 'numeric' }),
            hour: 'numeric',
            minute: '2-digit',
          })}
    </time>
  )
}
