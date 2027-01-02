import type { WorkUpdate } from '../../shared/production/contracts.ts'
import { teamMembers, type Crew } from '../../shared/production/staffing.ts'

// A reply's 'to' names its parent. Only a handoff explicitly routes to it.
export function workAudience(crew: Crew, row: WorkUpdate) {
  return roomAudience(crew, row.agent, row.kind === 'handoff' ? row.to : undefined, row.text)
}

// Match an exact handoff first (including a person's full display name).
// Preserve the sender's order, not the roster's. Never guess between names.
export function roomAudience(
  crew: Crew,
  author: string | undefined,
  to: string | undefined,
  text: string,
) {
  const candidates = [...new Map(teamMembers(crew).map((m) => [m.id, m])).values()]
  const byName = (name: string) => candidates.filter((m) => m.name.toLowerCase() === name)
  const destination = to?.trim().toLowerCase()
  const direct =
    destination && byName(destination).length
      ? [destination]
      : (destination?.split(/\s*(?:,|&|\band\b)\s*/u).filter(Boolean) ?? [])
  const mentions: string[] = []
  const plain = text.toLowerCase().replace(/\x60[^\x60]*\x60/g, ' ')
  const namesByLength = candidates
    .map((m) => m.name.toLowerCase())
    .sort((a, b) => b.length - a.length)
  for (const match of plain.matchAll(/(?:^|[\s,:(])@/gu)) {
    const rest = plain.slice(match.index + match[0].length)
    const name = namesByLength.find(
      (n) => rest.startsWith(n) && !/^[\p{L}\p{N}_'/-]/u.test(rest.slice(n.length)),
    )
    if (name) mentions.push(name)
  }
  const names = direct.some((n) => byName(n).length) ? direct : mentions
  return [...new Set(names)].flatMap((name) => {
    const matches = byName(name)
    return matches.length === 1 && matches[0].id !== author ? matches : []
  })
}
