type Row = { id: string }
export type Tail = { scope: string; id: string }

// Ignore history hydration, filters, same-message deltas and deleting the
// last message. Only animate a newly appended tail in the same conversation.
export function arrival(previous: Tail | undefined, scope: string, rows: Row[]) {
  const last = rows.at(-1)
  if (!last) return { phase: 'empty' } as const
  const tail = { scope, id: last.id }
  if (previous?.scope === scope && previous.id !== tail.id && rows.at(-2)?.id === previous.id)
    return { phase: 'appended', tail } as const
  return { phase: 'settled', tail } as const
}
