import { z } from 'zod'
import { runtime } from './models.ts'
import type { RecordItem } from './contracts.ts'

export const roles = ['Lead', 'Builder', 'Tester', 'Reviewer'] as const
export const agentInstructionLimit = 16_000
export const builtins = { Lead: 'lead', Builder: 'build', Tester: 'test', Reviewer: 'review' }
const assignment = z.object({
  role: z.enum(roles),
  agent: z.string().min(1),
  brief: z.string().max(1200),
})
const name = z.string().trim().min(1).max(62)
export function orderError(steps: { role: string }[]) {
  const firstTest = steps.findIndex((s) => s.role === 'Tester')
  if (steps.at(-1)?.role !== 'Reviewer' || steps.slice(0, -1).some((s) => s.role === 'Reviewer'))
    return 'Finish with one Reviewer.'
  if (firstTest < 0) return 'Add a Tester before review.'
  if (steps.slice(firstTest).some((s) => s.role === 'Builder'))
    return 'Place all Builders before testing.'
  if (steps.slice(1).some((s) => s.role === 'Lead')) return 'The optional Lead goes first.'
}
const team = z.object({
  id: z.string(),
  name,
  repo: z.string().min(1).optional(),
  steps: z.array(assignment).min(2).max(10),
})
export const pipeline = team.refine((t) => !orderError(t.steps))
export const snapshot = team
  .extend({
    steps: z
      .array(
        assignment.extend({ name, body: z.string().max(agentInstructionLimit), ...runtime.shape }),
      )
      .min(2)
      .max(10),
  })
  .refine((t) => !orderError(t.steps))
export type Pipeline = z.infer<typeof pipeline>
export type Snapshot = z.infer<typeof snapshot>
export const standard: Pipeline = {
  id: 'default',
  name: 'Standard delivery',
  steps: roles.map((role) => ({ role, agent: builtins[role], brief: '' })),
}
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
      team.id === standard.id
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
      (a.repo === undefined || a.repo === team.repo || team.id === standard.id),
  )
}
export function resolveAgent(agents: RecordItem[], name: string) {
  return (
    agents.find((a) => a.name === name) ||
    agents.find((a) => a.id === builtins[name as keyof typeof builtins])
  )
}
export function agentRole(agent: RecordItem) {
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
export function freezeTeam(team: Pipeline, profiles: RecordItem[]): Snapshot {
  const agents = pipelineAgents(team, profiles)
  return {
    ...team,
    steps: team.steps.map((s) => {
      const a =
        agents.find((a) => a.id === s.agent) ||
        (team.id === 'default' ? resolveAgent(agents, s.role) : undefined)
      return {
        ...s,
        name: a?.name || s.role,
        body: a?.body || '',
        model: a?.model,
        effort: a?.effort || (s.role === 'Reviewer' ? 'high' : 'medium'),
      }
    }),
  }
}
export function turns(budget: number, team?: Snapshot) {
  const steps = team?.steps || standard.steps
  return steps.length * budget - (steps[0].role === 'Lead' ? budget - 1 : 0)
}
