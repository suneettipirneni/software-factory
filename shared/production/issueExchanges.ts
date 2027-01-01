import type { WorkUpdate } from './contracts.ts'

// Readers and renderers must agree on which messages can be answered.
// Walk in publication order so a missing or ambiguous ancestor invalidates
// its entire branch, and an emoji can never become a conversation target.
export function issueExchanges(log: WorkUpdate[]) {
  const unique = new Map<number, WorkUpdate | null>()
  for (const row of log) unique.set(row.seq, unique.has(row.seq) ? null : row)
  const messages = new Map<number, WorkUpdate>()
  const parents = new Map<WorkUpdate, WorkUpdate>()
  const responded = new Set<string>()
  for (const row of log) {
    if (unique.get(row.seq) !== row) continue
    if (row.replyTo === undefined) {
      if (row.kind === 'finding' || row.kind === 'handoff') messages.set(row.seq, row)
      continue
    }
    if (row.kind !== 'reply' && row.kind !== 'social' && row.kind !== 'reaction') continue
    const parent = messages.get(row.replyTo)
    if (!parent || parent.seq >= row.seq || parent.agent === row.agent) continue
    const key = JSON.stringify([
      parent.seq,
      row.agent,
      row.kind,
      row.kind === 'reaction' ? null : row.text,
    ])
    if (responded.has(key)) continue
    responded.add(key)
    parents.set(row, parent)
    if (row.kind !== 'reaction') messages.set(row.seq, row)
  }
  return { unique, messages, parents }
}
