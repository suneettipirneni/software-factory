import type { RecordItem } from '../../shared/contracts.ts'
import type { ProductionState } from '../../shared/production/contracts.ts'
import {
  staffProject,
  staffingTerms,
  staffedProfile,
  type Crew,
  type Specialist,
} from '../../shared/production/staffing.ts'
import { colleague } from '../workspace/agentProfiles.ts'
import { availableSpecialties } from '../workspace/specialistProfiles.ts'

export const duties = {
  delivery: 'Delivery',
  lead: 'Project lead',
  first: 'Builder',
  second: 'Second builder',
  tester: 'Testing',
  reviewer: 'Review',
  quality: 'QA lead',
}
type Duty = keyof typeof duties
export const seats = Object.keys(duties) as Duty[]
type Candidate = { person: Specialist; hire?: RecordItem }
type Picks = Partial<Record<Duty, Candidate>>
type Plan = {
  project: string
  matches: Set<string>
  options: Record<Duty, Candidate[]>
  picks: Picks
  edited: Duty[]
  context: string
  library: RecordItem[]
}
function eligible(duty: Duty, person: Specialist) {
  if (person.role === 'Builder') return duty === 'first' || duty === 'second'
  if (person.role === 'Tester') return duty === 'tester'
  if (person.role === 'Reviewer') return duty === 'reviewer'
  if (person.id === 'lead-delivery' || person.jobTitle === 'Delivery manager')
    return duty === 'delivery'
  if (person.id === 'lead-quality' || person.jobTitle === 'QA manager') return duty === 'quality'
  return duty === 'lead'
}

type Context = Pick<ProductionState, 'staffing' | 'experience' | 'revision'>

// Live checkpoints advance the project revision without changing the roster.
// The write still carries the latest server revision and validated profiles.
export function teamContext({ staffing, experience }: Context) {
  return JSON.stringify([staffing, experience?.stack, experience?.skills])
}

// Keep the same role and skill ranking used at goal admission. A new brief
// can replace past priorities, but never brings an excluded person back.
export function planTeam(
  library: RecordItem[],
  project: string,
  brief: string,
  data: Context,
  previous?: Plan,
): Plan {
  const { staffing, experience } = data
  const rows = library.filter((row) => row.kind === 'Agents' && (!row.repo || row.repo === project))
  const excluded = staffing?.excluded ?? []
  // Only retain proposed identities that are still available here. Reserve
  // their names before creating any newly eligible profiles.
  const templates = availableSpecialties(library, project, excluded)
  const retained = new Map<string, RecordItem>()
  if (previous?.project === project) {
    const names = new Set(
      library.filter((row) => row.kind === 'Agents').map((row) => row.name.trim().toLowerCase()),
    )
    const ids = new Set([...excluded, ...library.map((row) => row.id)])
    for (const duty of seats)
      for (const { hire } of previous.options[duty]) {
        if (
          !hire?.jobTitle ||
          hire.repo !== project ||
          ids.has(hire.id) ||
          names.has(hire.name.trim().toLowerCase())
        )
          continue
        if (templates.some((t) => t.jobTitle === hire.jobTitle)) retained.set(hire.jobTitle, hire)
      }
  }
  const hires: RecordItem[] = []
  for (const template of templates) {
    hires.push(
      retained.get(template.jobTitle) ??
        colleague([...library, ...retained.values(), ...hires], { ...template, repo: project }),
    )
  }
  const pool = [...rows, ...hires].filter((row) => !excluded.includes(row.id))
  const skills = experience?.skills
  const ranked = staffProject(pool, brief, experience?.stack ?? [], undefined, skills)
  const members = [
    ranked.delivery,
    ranked.lead,
    ...ranked.builders,
    ...ranked.reviewers,
    ranked.quality,
  ]
  const options = {} as Plan['options']
  const picks: Picks = {}
  const available = pool.flatMap((row) => {
    const person = staffedProfile(row, skills)
    return person ? [{ person, hire: hires.find((h) => h.id === row.id) }] : []
  })
  for (const duty of seats) {
    options[duty] = available.filter(({ person }) => eligible(duty, person))
    const match = members.find(
      (person) =>
        person &&
        eligible(duty, person) &&
        (duty !== 'second' || person.id !== picks.first?.person.id),
    )
    if (match) picks[duty] = options[duty].find((row) => row.person.id === match.id)
  }
  return {
    project,
    library,
    context: teamContext(data),
    options,
    picks,
    edited: [],
    matches: staffingTerms(brief),
  }
}

// Keep deliberate swaps across refresh, including a new specialist whose
// profile was saved before the previous priorities request failed.
function restorePicks(previous: Plan, current: Plan): Plan {
  if (previous.project !== current.project) return current
  const picks: Picks = {}
  const used = new Set<string>()
  for (const duty of previous.edited) {
    const old = previous.picks[duty]
    if (!old) continue
    const candidate = current.options[duty].find((row) => row.person.id === old.person.id)
    if (!candidate || used.has(candidate.person.id)) continue
    picks[duty] = candidate
    used.add(candidate.person.id)
  }
  for (const duty of seats) {
    if (previous.edited.includes(duty)) continue
    // Both builder slots share a pool. A deliberate swap can displace the
    // first recommendation into the second slot, or vice versa.
    const suggestions =
      duty === 'first' || duty === 'second'
        ? [current.picks.first, current.picks.second]
        : [current.picks[duty]]
    const suggested = suggestions.find((row) => row && !used.has(row.person.id))
    if (suggested) {
      picks[duty] = suggested
      used.add(suggested.person.id)
    }
  }
  return { ...current, picks, edited: previous.edited }
}

export function selection({ picks }: Plan) {
  const crew: Crew = {
    lead: picks.lead?.person,
    delivery: picks.delivery?.person,
    quality: picks.quality?.person,
    builders: [picks.first?.person, picks.second?.person].filter((person) => !!person),
    reviewers: [picks.tester?.person, picks.reviewer?.person].filter((person) => !!person),
  }
  const hires = Object.values(picks).flatMap((pick) => (pick?.hire ? [pick.hire] : []))
  return { crew, hires }
}

export type Planning = { detected?: boolean } & (
  | { phase: 'brief'; brief: string; previous?: Plan }
  | { phase: 'preview'; brief: string; plan: Plan }
  | { phase: 'saving'; brief: string; plan: Plan; token: number }
  | { phase: 'failed'; brief: string; plan: Plan; error: string }
)

type Event =
  | { type: 'edit'; brief: string; detected?: boolean; replace?: boolean }
  | { type: 'generate'; plan: Plan }
  | { type: 'refresh'; previous: Plan; plan: Plan; detectedBrief?: string }
  | { type: 'pick'; duty: Duty; id: string }
  | { type: 'save'; token: number; context: string; library: RecordItem[] }
  | { type: 'saved'; token: number }
  | { type: 'failed'; token: number; error: string }
export const startPlan: Planning = { phase: 'brief', brief: '' }
export function planTransition(state: Planning, event: Event): Planning {
  if (state.phase === 'saving') {
    if (event.type === 'saved' && event.token === state.token) return startPlan
    if (event.type === 'failed' && event.token === state.token)
      return {
        phase: 'failed',
        detected: state.detected,
        brief: state.brief,
        plan: state.plan,
        error: event.error,
      }
    return state
  }
  if (event.type === 'edit')
    return {
      phase: 'brief',
      brief: event.brief,
      detected: event.detected,
      previous: event.replace ? undefined : state.phase === 'brief' ? state.previous : state.plan,
    }
  if (event.type === 'refresh' && state.phase !== 'brief' && state.plan === event.previous) {
    const brief = state.detected ? event.detectedBrief : state.brief
    if (!brief?.trim()) return startPlan
    return {
      phase: 'preview',
      detected: state.detected,
      brief,
      plan: restorePicks(state.plan, event.plan),
    }
  }
  if (event.type === 'generate' && state.phase === 'brief' && state.brief.trim())
    return {
      phase: 'preview',
      brief: state.brief,
      detected: state.detected,
      plan: state.previous ? restorePicks(state.previous, event.plan) : event.plan,
    }
  if (state.phase !== 'preview') return state
  const { plan } = state
  if (
    event.type === 'save' &&
    plan.context === event.context &&
    plan.library === event.library &&
    selection(plan).crew.builders.length
  )
    return { ...state, phase: 'saving', token: event.token }
  if (event.type !== 'pick') return state
  const choice = plan.options[event.duty].find((c) => c.person.id === event.id)
  if (event.id && (!choice || Object.values(plan.picks).some((c) => c?.person.id === event.id)))
    return state
  return {
    ...state,
    plan: {
      ...plan,
      edited: [...new Set([...plan.edited, event.duty])],
      picks: { ...plan.picks, [event.duty]: choice },
    },
  }
}
