import type { ProductionState } from '../../shared/production/contracts.ts'

export function projectEvents(data: ProductionState | undefined, query: string) {
  if (!data) return []
  const tickets = new Map(data.tickets.map((t) => [t.id, t.title]))
  const trials = new Map(data.trials.map((t) => [t.id, t.reason]))
  return data.history
    .map(({ id, at, message }, index) => {
      const title = id && (tickets.get(id) || trials.get(id))
      const kind =
        id && tickets.has(id)
          ? 'Goal'
          : id && trials.has(id)
            ? 'Trial'
            : message.startsWith('Landing ·')
              ? 'Landing'
              : 'Skills'
      return { id, at, message, index, kind, title }
    })
    .filter((event) =>
      [event.kind, event.message, event.title].join(' ').toLowerCase().includes(query),
    )
}
