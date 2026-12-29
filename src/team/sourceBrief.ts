export type SourceBrief = {
  project: string
  objective: string
  locations: string[]
  check?: string
}

export function locationText(ref: string) {
  return JSON.stringify(ref)
}

// Keep existing operator text intact. A location removed from the edited
// message must disappear from its clickable attachments as well.
export function prepareDiscussion(brief: SourceBrief, draft: string, previous: string[]) {
  const locations = [...new Set([...previous, ...brief.locations])]
  const extra = brief.locations.filter((ref) => !draft.includes(locationText(ref)))
  const objective =
    brief.objective.trim() || 'Which change would address this, and how should we verify it?'
  const check = brief.check && 'Suggested verification · ' + brief.check
  const body = [
    draft,
    draft.includes(objective) ? undefined : objective,
    extra.length
      ? 'Source locations in this checkout\n' + extra.map((r) => '- ' + locationText(r)).join('\n')
      : undefined,
    check && !draft.includes(check) ? check : undefined,
  ]
    .filter(Boolean)
    .join('\n\n')
  if (body.length > 9000 || locations.length > 12) return { phase: 'full' as const }
  return { phase: 'ready' as const, body, locations }
}

export function sourceTarget(ref: string, paths: Set<string>) {
  if (paths.has(ref)) return { path: ref }
  const match = /#L([1-9]\d{0,7})(?:-L([1-9]\d{0,7}))?$/.exec(ref)
  if (!match) return
  const path = ref.slice(0, match.index)
  if (!paths.has(path)) return
  const start = Number(match[1]),
    end = Number(match[2] || start)
  if (start <= end) return { path, range: { start, end } }
}
