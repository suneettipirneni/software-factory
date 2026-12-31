import { draftPipeline } from '../src/goals/draftPipeline.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  automaticReview,
  builderRoutingError,
  canAgentWrite,
  flowTemplates,
  freezeTeam,
  identity,
  standard,
  type Pipeline,
} from '../shared/pipelines.ts'
import { legacyLibrary, openLibrary } from '../src/workspace/agentProfiles.ts'
import type { RecordItem } from '../shared/contracts.ts'

const repo = 'web'
const agents = openLibrary().filter((a) => a.kind === 'Agents')
const custom: Pipeline = { ...standard, id: 'delivery', repo }
function changeBuilder(team: Pipeline, id: string): Pipeline {
  return { ...team, steps: team.steps.map((s) => (s.role === 'Builder' ? { ...s, agent: id } : s)) }
}

test('only a visible saved Builder can receive write access, even if another role claims to build', () => {
  for (const agent of agents) {
    const allowed = agent.role === 'Builder'
    assert.equal(canAgentWrite(agents, repo, identity(agent)), allowed)
    assert.equal(
      canAgentWrite(agents, repo, { profileId: agent.id, profileRole: 'Builder' }),
      allowed,
    )
    assert.equal(canAgentWrite(agents, repo, identity(agent), [agent.id]), false)
    assert.equal(!builderRoutingError(changeBuilder(custom, agent.id), agents, repo), allowed)
  }
})

test('old names and renamed built-ins resolve without trusting deleted IDs, role spoofing or ambiguous records', () => {
  const legacy = legacyLibrary()
  const owner = legacy.find((agent) => agent.id === 'build')!
  owner.name = 'Nova'
  assert.ok(canAgentWrite(legacy, repo, { profile: 'Builder' }))
  assert.ok(canAgentWrite(legacy, repo, { profile: 'Nova' }))
  assert.ok(canAgentWrite(legacy, repo, { profileId: 'build', profile: 'Old name' }))
  for (const assignment of [
    {},
    { profileId: '' },
    { profile: 'Builder', profileId: 'removed' },
    { profile: 'Lead' },
    { profileId: 'build', profileRole: 'Tester' },
  ])
    assert.equal(canAgentWrite(legacy, repo, assignment), false)
  assert.equal(canAgentWrite([...legacy, owner], repo, { profileId: 'build' }), false)
  assert.equal(
    canAgentWrite([...legacy, { ...owner, id: 'other' }], repo, { profile: 'Nova' }),
    false,
  )
  assert.equal(canAgentWrite([{ ...owner, role: 'Lead' }], repo, { profileId: 'build' }), false)
  assert.equal(
    canAgentWrite([{ ...owner, id: 'lead', role: 'Builder' }], repo, { profileId: 'lead' }),
    false,
  )
})

test('project-private or excluded builders cannot escape their scope through a shared team or built-in template', () => {
  const builder: RecordItem = {
    id: 'build',
    name: 'Nova',
    kind: 'Agents',
    repo,
    role: 'Builder',
    body: 'Private',
  }
  const privateTeam = [builder]
  assert.equal(builderRoutingError(custom, privateTeam, repo), undefined)
  assert.ok(builderRoutingError(custom, privateTeam, 'other'))
  assert.ok(builderRoutingError({ ...custom, repo: undefined }, privateTeam, repo))
  for (const team of [standard, automaticReview]) {
    assert.equal(builderRoutingError(team, privateTeam, repo), undefined)
    assert.ok(builderRoutingError(team, privateTeam, 'other'))
    assert.ok(builderRoutingError(team, privateTeam, repo, ['build']))
  }
  assert.equal(canAgentWrite(privateTeam, 'other', { profileId: 'build' }), false)
})

test('every build step is checked including repeat stages, never falling back to a same-name replacement', () => {
  const pipeline = structuredClone(flowTemplates[0])
  assert.equal(builderRoutingError(pipeline, agents, repo), undefined)
  pipeline.steps[2].agent = 'lead-quality'
  assert.ok(builderRoutingError(pipeline, agents, repo))
  const replacement = legacyLibrary().map((agent) =>
    agent.id === 'build' ? { ...agent, id: 'other' } : agent,
  )
  assert.ok(builderRoutingError(standard, replacement, repo))
})

test('a saved pipeline loses its launchable state if a custom Builder becomes a Lead without changing names', () => {
  const team = changeBuilder(custom, 'build-api')
  const input = { repo, pipeline: freezeTeam(team, agents) }
  assert.equal(draftPipeline(input, [team], agents).phase, 'current')
  const changed = agents.map((a) => (a.id === 'build-api' ? { ...a, role: 'Lead' as const } : a))
  assert.equal(draftPipeline(input, [team], changed).phase, 'missing')
  const mismatch = changeBuilder(custom, 'lead-delivery')
  assert.equal(
    draftPipeline({ repo, pipeline: freezeTeam(mismatch, agents) }, [mismatch], agents).phase,
    'missing',
  )
})
