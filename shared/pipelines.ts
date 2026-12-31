import { z } from 'zod'
import { runtime, modelId, reasoning } from './models.ts'
import type { RecordItem } from './contracts.ts'

export const roles = ['Lead', 'Builder', 'Tester', 'Reviewer'] as const
export const agentInstructionLimit = 16_000
export const builtins = { Lead: 'lead', Builder: 'build', Tester: 'test', Reviewer: 'review' }
export const stageRoles = {
  Red: 'Builder',
  Green: 'Builder',
  Refactor: 'Builder',
  Baseline: 'Lead',
  Candidate: 'Builder',
  Measure: 'Tester',
} as const
const flow = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('tdd'),
    testName: z.string().trim().max(120).optional(),
    rerun: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal('climb'),
    objective: z.string().trim().min(1).max(160),
    metric: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,39}$/),
    direction: z.enum(['higher', 'lower']),
    threshold: z.number().nonnegative(),
    relative: z.boolean().optional(),
    target: z.number().optional(),
    samples: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
    plateau: z.number().int().min(1).max(5),
  }),
])
export type Flow = z.infer<typeof flow>
const assignment = z.object({
  label: z.string().trim().max(48).optional(),
  modelOverride: modelId.optional(),
  effortOverride: reasoning.optional(),
  stage: z.enum(['Red', 'Green', 'Refactor', 'Baseline', 'Candidate', 'Measure']).optional(),
  role: z.enum(roles),
  agent: z.string().min(1),
  brief: z.string().max(1200),
})
const name = z.string().trim().min(1).max(62)
export function orderError(
  steps: { role: string; agent?: string; stage?: keyof typeof stageRoles }[],
  config?: Flow,
) {
  if (!config && steps.some((s) => s.stage)) return 'Choose a flow for these stages.'
  if (config) {
    const expected =
      config.kind === 'tdd' ? ['Red', 'Green', 'Refactor'] : ['Baseline', 'Candidate', 'Measure']
    if (
      steps.some((s) => s.stage && stageRoles[s.stage] !== s.role) ||
      steps.flatMap((s) => (s.stage ? [s.stage] : [])).join() !== expected.join() ||
      expected.some((stage, i) => steps[i]?.stage !== stage)
    )
      return 'Start with ' + expected.join(' → ') + ' in this order.'
    if (steps.slice(3).some((s) => s.role === 'Builder'))
      return 'Only independent checks and review can follow these stages.'
    const builders = new Set(steps.filter((s) => s.role === 'Builder').map((s) => s.agent))
    const reviewer = steps.at(-1)?.agent
    if (
      builders.has(reviewer) ||
      steps.some((s) => s.role === 'Tester' && (builders.has(s.agent) || s.agent === reviewer))
    )
      return 'Use separate profiles for building, testing and review.'
    if (!flow.safeParse(config).success)
      return 'Enter an objective, a metric key starting with a letter (letters, digits, dots, dashes or underscores), and a non-negative threshold.'
  }
  const firstTest = steps.findIndex((s) => s.role === 'Tester')
  if (steps.at(-1)?.role !== 'Reviewer' || steps.slice(0, -1).some((s) => s.role === 'Reviewer'))
    return 'Finish with one Reviewer.'
  if (firstTest < 0) return 'Add a Tester before review.'
  if (steps.slice(firstTest).some((s) => s.role === 'Builder'))
    return 'Place all Builders before testing.'
  if (steps.slice(1).some((s) => s.role === 'Lead')) return 'The optional Lead goes first.'
}
const team = z.object({
  cycles: z.number().int().min(1).max(5).optional(),
  flow: flow.optional(),
  id: z.string(),
  name,
  repo: z.string().min(1).optional(),
  steps: z.array(assignment).min(2).max(10),
})
export const pipeline = team.refine((t) => !orderError(t.steps, t.flow))
export const snapshot = team
  .extend({
    steps: z
      .array(
        assignment.extend({ name, body: z.string().max(agentInstructionLimit), ...runtime.shape }),
      )
      .min(2)
      .max(10),
  })
  .refine((t) => !orderError(t.steps, t.flow))
export type Pipeline = z.infer<typeof pipeline>
export type Snapshot = z.infer<typeof snapshot>
export const standard: Pipeline = {
  id: 'default',
  name: 'Standard delivery',
  steps: roles.map((role) => ({ role, agent: builtins[role], brief: '' })),
}
export const automaticReview: Pipeline = {
  id: 'automatic-review',
  name: 'Automatic review',
  steps: [
    standard.steps[0],
    standard.steps[1],
    {
      ...standard.steps[2],
      label: 'Behavior',
      brief:
        'Reproduce the original scenario end to end. For UI changes use the real browser if available and capture visual evidence. Report any untested path.',
    },
    {
      ...standard.steps[2],
      label: 'Boundaries',
      brief:
        'Try to break the fix with adversarial inputs, empty values and boundary conditions. Run executable checks.',
    },
    {
      ...standard.steps[2],
      label: 'Regression',
      brief:
        'Check adjacent behavior for regressions. Run the relevant existing suite and inspect compatibility and unintended changes.',
    },
    {
      ...standard.steps[3],
      brief:
        'Independently verify the result. Challenge the three test reports and request revision if any concern is unresolved. A passing verdict approves local delivery only.',
    },
  ],
}
function stage(stage: keyof typeof stageRoles) {
  const role = stageRoles[stage]
  return { stage, role, agent: builtins[role], brief: '' }
}
export const flowTemplates: Pipeline[] = [
  {
    id: 'tdd',
    name: 'Test-driven development',
    flow: { kind: 'tdd' },
    steps: [stage('Red'), stage('Green'), stage('Refactor'), ...standard.steps.slice(2)],
  },
  {
    id: 'climb',
    name: 'Hill climbing',
    flow: {
      kind: 'climb',
      objective: 'Reduce median response time in milliseconds',
      metric: 'latency_ms',
      direction: 'lower',
      threshold: 0,
      plateau: 1,
    },
    steps: [stage('Baseline'), stage('Candidate'), stage('Measure'), standard.steps[3]],
  },
]
// Older teams have no project label and remain available as shared teams.
export function projectPipelines(all: Pipeline[], repo: string) {
  return all.filter((team) => team.repo === undefined || team.repo === repo)
}

// The editor replaces only the visible slice. A stale request may not move or
// overwrite a private team from a different project, even with a matching ID.
export function mergeProjectPipelines(all: Pipeline[], visible: Pipeline[], repo: string) {
  const hidden = all.filter((team) => team.repo !== undefined && team.repo !== repo)
  const ids = new Set(hidden.map((team) => team.id))
  for (const team of visible) {
    if (
      (team.repo !== undefined && team.repo !== repo) ||
      ids.has(team.id) ||
      team.id === standard.id ||
      team.id === automaticReview.id
    )
      throw Error('Team scope changed. Reopen Teams and try again.')
    ids.add(team.id)
    if (
      team.repo === undefined &&
      hidden.some((other) => other.name.toLowerCase() === team.name.toLowerCase()) &&
      !all.some(
        (previous) =>
          previous.id === team.id && previous.repo === undefined && previous.name === team.name,
      )
    )
      throw Error('This name is already in use in another project. Choose a different shared name.')
  }
  return [...visible, ...hidden]
}

export function pipelineAgents(team: Pipeline, agents: RecordItem[]) {
  return agents.filter(
    (a) =>
      a.kind === 'Agents' &&
      (a.repo === undefined ||
        a.repo === team.repo ||
        team.id === standard.id ||
        team.id === automaticReview.id),
  )
}
export function resolveAgent(agents: RecordItem[], name: string) {
  return (
    agents.find((a) => a.name === name) ||
    agents.find((a) => a.id === builtins[name as keyof typeof builtins])
  )
}
export function agentRole(agent: Pick<RecordItem, 'id' | 'role'>) {
  return roles.find((role) => builtins[role] === agent.id) ?? agent.role ?? 'Builder'
}
export function identity(agent: RecordItem) {
  return { profile: agent.name, profileId: agent.id, profileRole: agentRole(agent) }
}
// A deleted specialist must never silently route to a replacement with the same name.
// Legacy sessions only have a name, including the original labels of renamed built-ins.
export function assignedAgent(
  agents: RecordItem[],
  assignment: { profile?: string; profileId?: string },
) {
  return assignment.profileId
    ? agents.find((a) => a.id === assignment.profileId)
    : resolveAgent(agents, assignment.profile || 'Builder')
}
type AgentAssignment = { profileId?: string; profile?: string; profileRole?: string }

// Resolve permissions from saved profiles, never from a requested title or role.
// A legacy name can identify an agent only when no stable ID was supplied.
export function canAgentWrite(
  profiles: RecordItem[],
  repo: string,
  assignment: AgentAssignment,
  excluded: readonly string[] = [],
): boolean {
  if (assignment.profileRole !== undefined && assignment.profileRole !== 'Builder') return false
  const visible = profiles.filter(
    (a) => a.kind === 'Agents' && (a.repo === undefined || a.repo === repo),
  )
  const { profileId, profile } = assignment
  if (profileId !== undefined ? !profileId.trim() : !profile?.trim()) return false
  const agent = assignedAgent(visible, assignment)
  if (!agent || excluded.includes(agent.id) || !agent.id.trim()) return false
  if (visible.filter((a) => a.id === agent.id).length !== 1) return false
  if (profileId === undefined && visible.filter((a) => a.name === agent.name).length !== 1)
    return false
  if (agent.role && agent.role !== 'Builder') return false
  if (!agent.role && roles.some((role) => role !== 'Builder' && role === agent.name)) return false
  return agentRole(agent) === 'Builder'
}

export function builderRoutingError(
  team: Pipeline,
  profiles: RecordItem[],
  repo: string,
  excluded: readonly string[] = [],
): string | undefined {
  if (team.repo !== undefined && team.repo !== repo) return 'Choose a pipeline for this project.'
  const available = pipelineAgents(team, profiles)
  for (const step of team.steps) {
    if (step.role !== 'Builder') continue
    if (!canAgentWrite(available, repo, { profileId: step.agent }, excluded))
      return 'Choose an available Builder for each build step in Teams.'
  }
}

export function freezeTeam(team: Pipeline, profiles: RecordItem[]): Snapshot {
  const agents = pipelineAgents(team, profiles)
  return {
    ...team,
    ...(team.flow ? { flow: { ...team.flow } } : {}),
    steps: team.steps.map((s) => {
      const a =
        agents.find((a) => a.id === s.agent) ||
        (team.id === 'default' ? resolveAgent(agents, s.role) : undefined)
      return {
        ...s,
        name:
          team.id === automaticReview.id && s.label
            ? (a?.name || s.role).slice(0, 44) + ' · ' + s.label
            : a?.name || s.role,
        body: a?.body || '',
        model: s.modelOverride ?? a?.model,
        effort: s.effortOverride || a?.effort || (s.role === 'Reviewer' ? 'high' : 'medium'),
      }
    }),
  }
}
// Lead scoping, TDD Red and optimization baselines run once. Use the
// same cursor for dispatch, handoff previews and the total turn budget.
export function repeatSlot(team?: Snapshot) {
  return team?.flow || (team ?? standard).steps[0]?.role === 'Lead' ? 1 : 0
}
export function turns(budget: number, team?: Snapshot) {
  return (team ?? standard).steps.length * budget - repeatSlot(team) * (budget - 1)
}
