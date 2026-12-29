import type { RecordItem } from '../../shared/contracts.ts'
import { roles, builtins } from '../../shared/pipelines.ts'
import type { Task } from './types.ts'

export { agentRole, identity, assignedAgent } from '../../shared/pipelines.ts'
export function taskRole(t: Task) {
  const known =
    t.goalRole || t.profileRole || roles.find((r) => builtins[r] === t.profileId || r === t.profile)
  if (known) return known
  if (t.source !== 'Demo' || t.profile) return 'Builder'
  return t.stage === 'Testing'
    ? 'Tester'
    : t.stage === 'Review'
      ? 'Reviewer'
      : t.stage === 'Planning'
        ? 'Lead'
        : 'Builder'
}
export function taskName(t: Task) {
  return t.profile || (t.source === 'Transcript' ? t.agent + ' import' : taskRole(t))
}
export function belongsTo(t: Task, agent: RecordItem) {
  if (t.source === 'Transcript') return false
  if (t.profileId) return t.profileId === agent.id
  if (t.profile)
    return (
      t.profile === agent.name || roles.some((r) => r === t.profile && builtins[r] === agent.id)
    )
  return builtins[taskRole(t)] === agent.id
}

// Show the current profile in session lists. Keep the name used at dispatch on the
// transcript itself and include it in searches even after the profile changes.
export function sessionAgent(t: Task, agents: RecordItem[]) {
  const current = agents.find((a) => belongsTo(t, a))
  if (current) return current.name
  return t.profileId ? taskName(t) + ' (removed)' : taskName(t)
}

export function viewAgent(view: { agent: string; agentId?: string }, agents: RecordItem[]) {
  return view.agentId
    ? agents.find((a) => a.id === view.agentId)?.name || view.agent + ' (removed)'
    : view.agent
}
