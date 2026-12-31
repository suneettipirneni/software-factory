import type { RecordItem } from '../../shared/contracts.ts'
import type { GoalInput } from '../../shared/loops.ts'
import {
  automaticReview,
  builderRoutingError,
  freezeTeam,
  pipeline,
  pipelineAgents,
  projectPipelines,
  snapshot,
  standard,
  type Pipeline,
  type Snapshot,
} from '../../shared/pipelines.ts'

type DraftPipeline = { phase: 'missing' } | { phase: 'current' | 'changed'; pipeline: Snapshot }

function matches(saved: Snapshot, live: Snapshot) {
  return (
    JSON.stringify(saved.flow) === JSON.stringify(live.flow) &&
    saved.cycles === live.cycles &&
    saved.id === live.id &&
    saved.repo === live.repo &&
    saved.name === live.name &&
    saved.steps.length === live.steps.length &&
    saved.steps.every((step, index) => {
      const next = live.steps[index]
      return (
        step.label === next.label &&
        step.stage === next.stage &&
        step.agent === next.agent &&
        step.role === next.role &&
        step.name === next.name &&
        step.brief === next.brief &&
        step.body === next.body &&
        step.model === next.model &&
        step.effort === next.effort
      )
    })
  )
}

export function draftPipeline(
  input: Pick<GoalInput, 'repo' | 'pipeline'>,
  teams: Pipeline[],
  agents: RecordItem[],
): DraftPipeline {
  const saved = snapshot.safeParse(input.pipeline)
  if (!saved.success || !saved.data.id.trim() || !input.repo.trim()) return { phase: 'missing' }
  const { id, repo } = saved.data
  if (repo !== undefined && repo !== input.repo) return { phase: 'missing' }

  const choices =
    id === automaticReview.id
      ? [automaticReview]
      : id === standard.id
        ? [standard]
        : projectPipelines(teams, input.repo).filter((t) => t.id === id)
  if (choices.length !== 1) return { phase: 'missing' }
  const team = pipeline.safeParse(choices[0])
  if (!team.success || builderRoutingError(team.data, agents, input.repo))
    return { phase: 'missing' }

  // Standard delivery accepts project profiles. Restrict those to the draft's
  // project and resolve every ID before freezeTeam can fall back to a name.
  const profiles = pipelineAgents(
    team.data,
    agents.filter((a) => a.repo === undefined || a.repo === input.repo),
  )
  for (const step of team.data.steps) {
    const assigned = profiles.filter((a) => a.id === step.agent)
    if (
      !step.agent.trim() ||
      assigned.length !== 1 ||
      !assigned[0].name.trim() ||
      typeof assigned[0].body !== 'string'
    )
      return { phase: 'missing' }
  }
  const live = snapshot.safeParse(freezeTeam(team.data, profiles))
  if (!live.success) return { phase: 'missing' }
  return { phase: matches(saved.data, live.data) ? 'current' : 'changed', pipeline: live.data }
}
