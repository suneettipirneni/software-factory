// Parse the new message only. Code, quoted lines, emails and package scopes
// must not recruit a reader. Prefer the longest full name and reject ties.
export function teammateMentions<T extends { id: string; name: string }>(
  text: string,
  roster: T[],
): T[] {
  if (!text.includes('@')) return []
  const names = new Map<string, Map<string, T>>()
  for (const person of roster) {
    const name = person.name.trim().toLowerCase()
    if (!name) continue
    const hits = names.get(name) ?? new Map<string, T>()
    hits.set(person.id, person)
    names.set(name, hits)
  }
  const sorted = [...names.keys()].sort((a, b) => b.length - a.length)
  const plain = text
    .toLowerCase()
    .replace(/(\x60{3}|~{3})[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/\x60[^\x60\n]*(?:\x60|$)|^[ \t]*>.*$/gm, ' ')
  const found = new Map<string, T>()
  for (const match of plain.matchAll(/(?:^|[\s,:(])@/gu)) {
    const rest = plain.slice(match.index + match[0].length)
    const name = sorted.find(
      (n) => rest.startsWith(n) && !/^[\p{L}\p{N}_'/-]/u.test(rest.slice(n.length)),
    )
    const hits = name && names.get(name)
    if (hits && hits.size === 1) for (const [id, person] of hits) found.set(id, person)
  }
  return [...found.values()]
}
