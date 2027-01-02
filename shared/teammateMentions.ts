// Parse the new message only. Code, quoted lines, emails and package scopes
// must not recruit a reader. Prefer the longest full name and reject ties.
export function teammateMentions<T extends { id: string; name: string }>(
  text: string,
  roster: T[],
): T[] {
  if (!text.includes('@')) return []
  const plain = text
    .replace(/(\x60{3}|~{3})[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/\x60[^\x60\n]*(?:\x60|$)|^[ \t]*>.*$/gm, ' ')
  return [
    ...new Map(mentionRanges(plain, roster).map(({ person }) => [person.id, person])).values(),
  ]
}

// Offsets refer to original plain text so rendering preserves casing, punctuation
// and repeated pings. Markdown renderers pass only unlinked prose nodes.
export function mentionRanges<T extends { id: string; name: string }>(text: string, roster: T[]) {
  const found: { person: T; start: number; end: number }[] = []
  if (!text.includes('@')) return found
  const names = new Map<string, Map<string, T>>()
  for (const person of roster) {
    const name = person.name.trim().toLowerCase()
    if (!name) continue
    const hits = names.get(name) ?? new Map<string, T>()
    hits.set(person.id, person)
    names.set(name, hits)
  }
  const sorted = [...names.keys()].sort((a, b) => b.length - a.length)
  for (const match of text.matchAll(/(?:^|[\s,:(])@/gu)) {
    const offset = match.index + match[0].length
    if (offset - 1 < (found.at(-1)?.end ?? 0)) continue
    const rest = text.slice(offset)
    const name = sorted.find(
      (n) =>
        rest.slice(0, n.length).toLowerCase() === n &&
        !/^[\p{L}\p{N}_'/-]/u.test(rest.slice(n.length)),
    )
    if (!name) continue
    const hits = names.get(name)!
    if (hits.size === 1)
      for (const person of hits.values())
        found.push({ person, start: offset - 1, end: offset + person.name.trim().length })
  }
  return found
}
