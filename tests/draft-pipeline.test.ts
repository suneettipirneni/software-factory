import assert from 'node:assert/strict'
import test from 'node:test'
import type { RecordItem } from '../shared/contracts.ts'
import type { GoalInput } from '../shared/loops.ts'
import { freezeTeam, standard, type Pipeline } from '../shared/pipelines.ts'
import { draftPipeline } from '../src/goals/draftPipeline.ts'

const repo = 'local/store'
const team: Pipeline = { ...standard, id: 'shipping', name: 'Shipping', repo }
const agents: RecordItem[] = standard.steps.map(({ agent, role }) => ({
  kind: 'Agents',
  id: agent,
  name: role,
  body: 'Instructions for ' + role,
  effort: role === 'Reviewer' ? 'high' : 'medium',
}))
function goal(plan: Pipeline = team, profiles = agents): GoalInput {
  return {
    repo,
    title: 'Ready for release',
    instructions: 'Verify totals',
    checks: ['Tests pass'],
    budget: 1,
    write: false,
    pipeline: freezeTeam(plan, profiles),
  }
}

test('standard uses the actual built-in IDs, including renamed profiles without role fields', () => {
  const profiles = agents.map((a) =>
    a.id === 'build' ? { ...a, name: 'Avery', effort: undefined } : a,
  )
  const input = goal(standard, profiles)
  const result = draftPipeline({ repo, pipeline: input.pipeline }, [], profiles)
  assert.equal(result.phase, 'current')
  assert.equal(result.pipeline.steps[1].name, 'Avery')
  assert.equal(result.pipeline.steps[1].effort, 'medium')
  assert.equal(result.pipeline.steps[3].effort, 'high')
  assert.equal(draftPipeline(input, [standard], profiles).phase, 'current')
})

test('field order and absent optional fields do not affect a persisted snapshot', () => {
  const input = goal()
  const saved = input.pipeline!
  const reordered = {
    ...input,
    pipeline: {
      steps: saved.steps.map(({ role, agent, name, brief, body, effort }) => ({
        name,
        effort,
        brief,
        body,
        role,
        agent,
      })),
      repo: saved.repo,
      name: saved.name,
      id: saved.id,
    },
  }
  assert.equal(draftPipeline(reordered, [team], [...agents].reverse()).phase, 'current')
  const shared = { ...team, repo: undefined }
  assert.equal(
    draftPipeline(JSON.parse(JSON.stringify(goal(shared))), [shared], agents).phase,
    'current',
  )
})

test('missing standard IDs never resolve by display name, even when freezeTeam produces an identical fallback', () => {
  const input = goal(standard)
  for (const id of ['lead', 'build', 'test', 'review']) {
    const replacement = agents.map((a) => (a.id === id ? { ...a, id: 'replacement' } : a))
    assert.deepEqual(freezeTeam(standard, replacement), input.pipeline)
    assert.deepEqual(draftPipeline(input, [], replacement), { phase: 'missing' })
  }
  assert.equal(draftPipeline(goal(standard, []), [], []).phase, 'missing')
  assert.equal(draftPipeline({ ...input, pipeline: undefined }, [team], agents).phase, 'missing')
})

test('missing, ambiguous, invalid and wrong-project teams and assignments are unavailable', () => {
  const input = goal()
  for (const options of [
    [],
    [team, team],
    [{ ...team, id: 'other' }],
    [{ ...team, repo: 'other' }],
    [{ ...team, steps: team.steps.slice(0, -1) }],
  ]) {
    assert.deepEqual(draftPipeline(input, options, agents), { phase: 'missing' })
  }
  assert.equal(
    draftPipeline({ ...input, repo: 'other' }, [{ ...team, repo: 'other' }], agents).phase,
    'missing',
  )
  for (const profiles of [
    agents.slice(1),
    [...agents, agents[1]],
    ...[
      { kind: 'Playbooks' as const },
      { id: 'different' },
      { name: ' ' },
      { body: 'a'.repeat(16001) },
      { repo: 'other' },
    ].map((change) => agents.map((a) => (a.id === 'build' ? { ...a, ...change } : a))),
  ]) {
    assert.deepEqual(draftPipeline(input, [team], profiles), { phase: 'missing' })
  }
})

test('shared teams require shared profiles, while project and standard teams accept profiles visible in this project', () => {
  const shared = { ...team, repo: undefined }
  const local = agents.map((a) => ({ ...a, repo }))
  const foreign = agents.map((a) => ({ ...a, repo: 'other' }))
  assert.equal(draftPipeline(goal(shared), [shared], local).phase, 'missing')
  assert.equal(draftPipeline(goal(), [team], local).phase, 'current')
  assert.equal(draftPipeline(goal(standard), [], local).phase, 'current')
  assert.equal(draftPipeline(goal(standard), [], foreign).phase, 'missing')
  assert.equal(draftPipeline(goal(), [shared], agents).phase, 'changed')
  assert.equal(draftPipeline(goal(shared), [team], agents).phase, 'changed')
})

test('changes return the current snapshot without mutating the saved input', () => {
  const input = goal()
  const original = structuredClone(input)
  for (const change of [
    { name: 'Builder 2' },
    { body: 'Revised instructions' },
    { model: 'gpt-test' },
    { effort: 'high' as const },
  ]) {
    const profiles = agents.map((a) => (a.id === 'build' ? { ...a, ...change } : a))
    assert.deepEqual(draftPipeline(input, [team], profiles), {
      phase: 'changed',
      pipeline: freezeTeam(team, profiles),
    })
  }
  const [lead, build, tester, reviewer] = team.steps
  const alternate = { ...agents[1], id: 'different' }
  for (const updated of [
    { ...team, name: 'New title' },
    { ...team, steps: [build, tester, reviewer] },
    { ...team, steps: [lead, { ...build, brief: 'Run first' }, tester, reviewer] },
    { ...team, steps: [lead, { ...build, role: 'Tester' as const }, tester, reviewer] },
    { ...team, steps: [lead, { ...build, agent: alternate.id }, tester, reviewer] },
  ]) {
    const profiles = [...agents, alternate]
    assert.deepEqual(draftPipeline(input, [updated], profiles), {
      phase: 'changed',
      pipeline: freezeTeam(updated, profiles),
    })
  }
  const first = { ...tester, brief: 'Unit tests' }
  const repeated = { ...team, steps: [lead, build, first, tester, reviewer] }
  const reordered = { ...team, steps: [lead, build, tester, first, reviewer] }
  assert.equal(draftPipeline(goal(repeated), [reordered], agents).phase, 'changed')
  assert.equal(draftPipeline(goal(repeated), [repeated], agents).phase, 'current')
  assert.deepEqual(input, original)
})
