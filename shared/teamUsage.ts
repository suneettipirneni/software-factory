import type { RecordItem } from './contracts.ts'
import type { ModelChoice, Runtime } from './models.ts'
import { agentRole } from './pipelines.ts'

export const presets = ['Light', 'Everyday', 'Frontier'] as const
export type TeamUsage = (typeof presets)[number]
const families = ['luna', 'terra', 'sol', 'astra']
export function usageModels(ids: readonly string[], usage: TeamUsage) {
  const highest = presets.indexOf(usage) + 1
  const ranked = ids.map((id) => ({
    id,
    rank: families.indexOf(id.toLowerCase().split(/[-/]/).at(-1)!),
  }))
  // Older installations can report a completely different set of model IDs.
  if (!ranked.some((m) => m.rank >= 0)) return [...ids]
  return ranked
    .filter((m) => m.rank >= 0 && m.rank <= highest)
    .sort((a, b) => b.rank - a.rank || b.id.localeCompare(a.id, 'en', { numeric: true }))
    .map((m) => m.id)
}
export function visualWork(person: Pick<RecordItem, 'jobTitle' | 'expertise'>) {
  return [person.jobTitle, ...(person.expertise ?? [])].some((s) =>
    /\b(ui|ux|front[ -]?end|visual design|design systems?|product design(?:er)?|interaction design|interface design|design manager)\b/i.test(
      s ?? '',
    ),
  )
}
export function teamPolicy(models: readonly ModelChoice[], usage: TeamUsage) {
  const ids = models.map((m) => m.id)
  const allowed = usageModels(ids, usage)
  const supported = ids.some((id) => families.includes(id.toLowerCase().split(/[-/]/).at(-1)!))
  const available = allowed.map((id) => models.find((m) => m.id === id)!)
  const design = available[0]
  const standard = available.find((m) => !/-astra$/i.test(m.id)) ?? design
  const routine =
    available.find((m) =>
      usage === 'Light' ? /-luna$/i.test(m.id) : /-(terra|luna)$/i.test(m.id),
    ) ?? standard
  const blocked = supported && !design
  function assign(person: RecordItem): RecordItem {
    if (person.kind !== 'Agents' || !supported || !design) return person
    const role = agentRole(person)
    const visual = visualWork(person)
    const demanding = visual || role === 'Reviewer' || role === 'Builder'
    const pick =
      available.find((m) => m.id === person.model) ??
      (demanding ? design : role === 'Tester' ? standard : routine)
    const target: Runtime['effort'] =
      person.model === pick.id && person.effort
        ? person.effort
        : visual
          ? 'high'
          : role === 'Lead'
            ? 'low'
            : 'medium'
    const effort =
      !pick.efforts.length || pick.efforts.includes(target)
        ? target
        : pick.efforts.includes('medium')
          ? 'medium'
          : pick.efforts[0]
    if (person.model === pick.id && person.effort === effort) return person
    return { ...person, model: pick.id, effort }
  }
  return { usage, assign, blocked, supported, allowed, design, standard, routine }
}
