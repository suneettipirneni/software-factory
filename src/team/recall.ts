// Only rank already admitted exchanges. Score once per distinct term so
// repetition can't crowd out the user's latest correction.
const words = (s: string) =>
  new Set(
    s
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu)
      ?.filter((w) => w.length > 2 || /[\d\p{Script=Han}]/u.test(w)),
  )
export type Exchange = { line: string; text: string }

// Newest first in, chronological JSON lines out. Keep recent turns for
// "that one" alongside rare matches for explicit references.
export function recall(exchanges: Exchange[], query: string, budget: number, limit = Infinity) {
  const terms = words(query.slice(0, 2000))
  const counts = new Map<string, number>()
  const ranked = exchanges.map(({ line, text }, index) => {
    const matches = terms.size ? [...words(text)].filter((word) => terms.has(word)) : []
    for (const w of matches) counts.set(w, (counts.get(w) ?? 0) + 1)
    return { line, index, matches, score: 0 }
  })
  for (const row of ranked) {
    if (row.index < 2) {
      row.score = Infinity
      continue
    }
    row.score = row.matches.reduce(
      (score, w) => score + Math.log((ranked.length + 1) / ((counts.get(w) ?? 0) + 1)),
      0,
    )
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index)
  const chosen: typeof ranked = []
  for (const item of ranked) {
    if (chosen.length === limit) break
    if (item.line.length + 1 > budget) continue
    chosen.push(item)
    budget -= item.line.length + 1
  }
  return chosen.sort((a, b) => b.index - a.index).map((x) => x.line)
}
