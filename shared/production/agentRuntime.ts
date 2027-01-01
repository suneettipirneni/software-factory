import type { ModelChoice, Runtime } from '../models.ts'
import { conversationalModels } from './modelAssignment.ts'
import type { Crew } from './staffing.ts'

// A model ID can occur in several independent sessions. Attribute settings by seat.
export function seatPerson(team: Crew | undefined, slot: number) {
  return slot < 2 ? team?.builders[slot] : team?.reviewers[slot - 2]
}

// Reserve preferred IDs first, then fill gaps in CLI order. A small catalog
// ties seats together, so each preference applies to its entire model group.
export function preferredModels(ids: readonly string[], team: Crew) {
  const pool = ids.slice(0, 4)
  const layout = conversationalModels(pool)
  const reserved = new Map<number, string>()
  const used = new Set<string>()
  for (const [slot, id] of layout.entries()) {
    const index = pool.indexOf(id)
    const preferred = seatPerson(team, slot)?.model
    if (preferred && ids.includes(preferred) && !reserved.has(index) && !used.has(preferred)) {
      reserved.set(index, preferred)
      used.add(preferred)
    }
  }
  const rest = ids.filter((id) => !used.has(id))
  return pool.map((_, index) => reserved.get(index) ?? rest.shift()!)
}

export type Assignment = {
  catalog?: readonly ModelChoice[]
  person?: Partial<Runtime>
  fixedModel?: boolean
}

// Comparison and browser seats keep the admitted model even after a staffing
// change. Managers outside the vote can use their own available model.
export function workerRuntime(fallback: string, { catalog, person, fixedModel }: Assignment) {
  const preferred = fixedModel ? undefined : person?.model
  const choice =
    catalog?.find((row) => row.id === preferred) ?? catalog?.find((row) => row.id === fallback)
  const effort = person?.effort ?? 'medium'
  if (!choice) return { model: fallback, effort }
  const { id: model, efforts, recommended } = choice
  if (!efforts.length || efforts.includes(effort)) return { model, effort }
  if (efforts.includes('medium')) return { model, effort: 'medium' as const }
  return { model, effort: recommended && efforts.includes(recommended) ? recommended : efforts[0] }
}
