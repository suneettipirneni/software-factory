import type { WorkUpdate } from '../../shared/production/contracts.ts'

export function words(text: string) {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
}

// Retrieve older public context using the room itself as a small corpus.
// Rare shared terms beat common words. Keep the original authors and order.
export function earlierContext(
  publicRows: WorkUpdate[],
  included: Set<number>,
  query: string,
  member: string,
  priority?: number,
) {
  const terms = words(query)
  const counts = new Map<string, number>()
  const docs = publicRows.map((row) => {
    const tokens = words(row.text)
    for (const token of tokens) counts.set(token, 1 + (counts.get(token) ?? 0))
    return { row, tokens }
  })
  const ranked = docs
    .flatMap(({ row, tokens }) => {
      if (included.has(row.seq)) return []
      let score = 0
      for (const token of tokens)
        if (terms.has(token)) score += Math.log((1 + docs.length) / (1 + counts.get(token)!))
      if (row.to === member) score += 3
      // Reserve room for a direct request the worker missed, including its
      // later replies. Other older messages still compete on topical relevance.
      if (row.seq === priority) return [{ row, score: Number.MAX_SAFE_INTEGER }]
      if (score <= 0) return []
      return [{ row, score: score / Math.sqrt(tokens.size || 1) }]
    })
    .sort((a, b) => b.score - a.score || b.row.seq - a.row.seq)
  const selected = new Map<number, WorkUpdate>()
  const byId = new Map(publicRows.map((row) => [row.seq, row]))
  // Retrieve the answer along with a matching question. Short corrections
  // like “Only in B” often share no search terms with the original report.
  const latest = new Map<number, WorkUpdate>()
  for (const row of publicRows) {
    if (row.replyTo !== undefined && row.kind === 'reply') latest.set(row.replyTo, row)
  }
  for (const { row } of ranked) {
    if (selected.size >= 4) break
    if (row.replyTo !== undefined && !included.has(row.replyTo)) {
      const parent = byId.get(row.replyTo)
      if (parent) selected.set(parent.seq, parent)
    }
    selected.set(row.seq, row)
    let next = latest.get(row.seq)
    while (next && !included.has(next.seq) && !selected.has(next.seq) && selected.size < 6) {
      selected.set(next.seq, next)
      next = latest.get(next.seq)
    }
  }
  return [...selected.values()].sort((a, b) => a.seq - b.seq)
}
