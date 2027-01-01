import { projectRoster } from './projectRoster.ts'
import { specialistProfiles } from './specialistProfiles.ts'
import type { RecordItem } from '../../shared/contracts.ts'
import { firstName } from '../../shared/personnel.ts'
import { agentRole, resolveAgent } from '../../shared/pipelines.ts'

const lead: RecordItem = {
  kind: 'Agents',
  name: 'Lead',
  body: 'Clarify the scope and plan verifiable milestones. Call out assumptions and identify the first independent check.',
  effort: 'medium',
  id: 'lead',
}
const defaults: RecordItem[] = [
  {
    kind: 'Agents',
    name: 'Builder',
    body: 'Own the requested behavior end to end. Check existing conventions, trace affected callers and preserve unrelated work. Verify the result and a realistic failure case after the final edit. Report outcomes, evidence and remaining risks.',
    effort: 'medium',
    id: 'build',
  },
  {
    kind: 'Agents',
    name: 'Reviewer',
    body: 'Review changes for correctness, accessibility, and regressions. Report prioritized findings with file locations and reproduction steps. Do not edit files.',
    effort: 'high',
    id: 'review',
  },
  {
    kind: 'Agents',
    name: 'Tester',
    body: 'Reproduce the reported behavior, add focused regression coverage when permitted, run the relevant suite and report the evidence.',
    effort: 'medium',
    id: 'test',
  },
  {
    kind: 'Playbooks',
    id: 'release',
    name: 'Release readiness',
    profile: 'Reviewer',
    body: 'Inspect the current branch and working tree. Identify missing verification, breaking changes and user-facing risks. Produce a go or no-go recommendation. Do not publish anything.',
  },
  {
    kind: 'Playbooks',
    id: 'repro',
    name: 'Regression check',
    profile: 'Tester',
    body: 'Identify affected public behavior. Verify both successful and failing paths, including edge cases. Summarize gaps and exact commands run.',
  },
  {
    kind: 'Playbooks',
    id: 'fix',
    name: 'Fix a bug',
    profile: 'Builder',
    body: 'Reproduce the issue, isolate the root cause, implement a focused fix, and verify with a regression test.',
  },
  {
    kind: 'Knowledge',
    id: 'standards',
    name: 'Review standards',
    body: 'Include evidence for each behavioral claim. For interface changes check keyboard controls and layouts at 320px and desktop widths.',
  },
  {
    kind: 'Automations',
    id: 'daily',
    name: 'Daily release check',
    body: 'release',
    cadence: 'Daily',
    repo: 'acme/web',
    enabled: false,
  },
]

export function legacyLibrary(): RecordItem[] {
  return structuredClone([...defaults, lead])
}

export function colleague(
  rows: RecordItem[],
  template: Partial<RecordItem> = {},
  draw?: number,
): RecordItem {
  const role = template.id
    ? agentRole({ id: template.id, role: template.role })
    : (template.role ?? 'Builder')
  return {
    kind: 'Agents',
    id: crypto.randomUUID(),
    name: firstName(
      rows.filter((row) => row.kind === 'Agents').map((row) => row.name),
      draw,
    ),
    role,
    jobTitle: template.jobTitle,
    model: template.model,
    effort: template.effort ?? 'medium',
    body: template.body ?? '',
    expertise: template.expertise?.slice(),
    repo: template.repo,
  }
}

export function openLibrary(
  saved?: RecordItem[],
  workspace?: string,
  overview?: string[],
): RecordItem[] {
  // Even an empty library is an operator decision. Never recreate a retired
  // lead, or rename an identity referenced by messages, jobs or playbooks.
  if (saved) return saved
  const agents = addProfiles([], overview ? projectRoster(overview) : specialistProfiles, workspace)
  const resources = legacyLibrary().filter((item) => item.kind !== 'Agents')
  for (const book of resources) {
    if (book.kind === 'Playbooks' && book.profile)
      book.profile = resolveAgent(agents, book.profile)?.name
  }
  return [...agents, ...resources]
}

export function missingSpecialists(rows: RecordItem[]) {
  const used = new Set(rows.map((item) => item.id))
  return specialistProfiles.filter(
    (profile) =>
      !used.has(profile.id) &&
      !rows.some((row) => row.kind === 'Agents' && !row.repo && row.jobTitle === profile.jobTitle),
  )
}

export function addSpecialists(rows: RecordItem[], workspace?: string): RecordItem[] {
  return addProfiles(rows, missingSpecialists(rows), workspace)
}

function addProfiles(rows: RecordItem[], profiles: typeof specialistProfiles, workspace?: string) {
  const next = [...rows]
  for (const profile of profiles) {
    // Simultaneous first opens must propose identical names before either
    // window saves the library. Later hires still get a fresh random name.
    let draw: number | undefined
    if (workspace) {
      let seed = 2166136261
      for (const ch of workspace + '/' + profile.id)
        seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619)
      draw = (seed >>> 0) / 2 ** 32
    }
    const person = colleague(next, profile, draw)
    next.push({
      ...person,
      id: profile.id,
      effort: profile.role === 'Reviewer' ? 'high' : 'medium',
    })
  }
  return next
}

export function expertiseList(value: string) {
  const labels = value
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean)
  return labels.filter(
    (label, index) =>
      labels.findIndex((other) => other.toLowerCase() === label.toLowerCase()) === index,
  )
}
