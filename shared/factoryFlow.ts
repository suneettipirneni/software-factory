import type { Snapshot } from './pipelines.ts'

type Role = Snapshot['steps'][number]['role']
const transitions: Record<'start' | Role, readonly Role[]> = {
  start: ['Lead'],
  Lead: ['Builder'],
  Builder: ['Builder', 'Tester'],
  Tester: ['Tester', 'Reviewer'],
  Reviewer: [],
}

export function supportsFactoryFlow(pipeline: Snapshot | undefined): boolean {
  if (!pipeline) return true
  if (pipeline.flow) return false

  const assignments = new Map<string, Role>()
  let previous: 'start' | Role = 'start'
  for (const { role, agent, stage } of pipeline.steps) {
    if (stage || !transitions[previous].includes(role) || !agent.trim()) return false
    const assigned = assignments.get(agent)
    if (assigned && assigned !== role) return false
    assignments.set(agent, role)
    previous = role
  }
  return previous === 'Reviewer'
}
