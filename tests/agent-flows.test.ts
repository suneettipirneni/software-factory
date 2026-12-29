import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  flowTemplates,
  freezeTeam,
  pipeline,
  snapshot,
  standard,
  turns,
} from '../shared/pipelines.ts'
import { draftPipeline } from '../src/goals/draftPipeline.ts'
import type { RecordItem } from '../shared/contracts.ts'

const agents = standard.steps.map(
  ({ agent: id, role: name }) => ({ id, name, body: '', kind: 'Agents' }) as RecordItem,
)
test('flow contracts preserve legacy delivery, require ordered gates and independent profiles', () => {
  assert.deepEqual(pipeline.parse(standard), standard)
  for (const team of flowTemplates) {
    const frozen = freezeTeam(team, agents)
    assert.deepEqual(snapshot.parse(frozen), frozen)
    assert.equal(turns(3, frozen), team.steps.length * 3 - 2)
    const steps = structuredClone(team.steps)
    steps[1].agent = steps.at(-1)!.agent
    assert.equal(pipeline.safeParse({ ...team, steps }).success, false)
    assert.equal(snapshot.safeParse({ ...frozen, steps: frozen.steps.slice(1) }).success, false)
    assert.equal(pipeline.safeParse({ ...team, flow: undefined }).success, false)
  }
})
test('draft changes include metric settings and invalid thresholds fail closed', () => {
  const team = flowTemplates[1]
  assert.ok(team.flow?.kind === 'climb')
  const input = { repo: 'local', pipeline: freezeTeam(team, agents) }
  assert.equal(draftPipeline(input, [team], agents).phase, 'current')
  const changed = { ...team, flow: { ...team.flow, threshold: 3 } }
  assert.equal(draftPipeline(input, [changed], agents).phase, 'changed')
  for (const threshold of [-1, Infinity, NaN])
    assert.equal(pipeline.safeParse({ ...team, flow: { ...team.flow, threshold } }).success, false)
})
