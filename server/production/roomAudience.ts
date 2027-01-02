import { teamMembers, type Crew } from '../../shared/production/staffing.ts'

// Match an exact handoff first (including a person's full display name).
// Preserve the sender's order, not the roster's. Never guess between names.
export function roomAudience(
  crew: Crew,
  author: string | undefined,
  to: string | undefined,
  text: string,
) {
  const candidates = teamMembers(crew)
  const byName = (name: string) => candidates.filter((m) => m.name.toLowerCase() === name)
  const destination = to?.trim().toLowerCase()
  const direct =
    destination && byName(destination).length
      ? [destination]
      : (destination?.split(/\s*(?:,|&|\band\b)\s*/u).filter(Boolean) ?? [])
  const mentions = Array.from(
    text.toLowerCase().matchAll(/(?:^|[\s,:(])@([\p{L}\p{N}_'-]+)/gu),
    (m) => m[1],
  )
  const names = direct.some((n) => byName(n).length) ? direct : mentions
  return [...new Set(names)].flatMap((name) => {
    const matches = byName(name)
    return matches.length === 1 && matches[0].id !== author ? matches : []
  })
}
