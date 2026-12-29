import assert from 'node:assert/strict'
import test from 'node:test'
import { proposePair, turnRequest } from '../src/team/discussion.ts'
import {
  configuredPlan,
  initialSettings,
  settingsTransition as step,
} from '../src/team/speakerSettings.ts'
import type { RecordItem } from '../shared/contracts.ts'
const agents: RecordItem[] = ['a', 'b'].map((id) => ({
  id,
  name: 'Alex',
  kind: 'Agents',
  body: id,
  model: 'original',
  effort: 'medium',
}))
const open = { type: 'open', id: 'a', value: { model: 'original', effort: 'medium' } } as const
const root = {
  id: 't',
  created: 1,
  author: 'You',
  body: 'Review',
  repo: 'app',
  channel: 'engineering',
}
test('ambiguous names require exact profile selection and custom settings follow the profile across swaps', () => {
  assert.ok(proposePair(agents, 'Alex', 'Alex', '4').error)
  const { plan } = proposePair(agents, 'b', 'a', '4', 'id')
  assert.ok(plan)
  const draft = step(initialSettings, open)
  assert.equal(configuredPlan(plan, draft), undefined)
  const custom = step(
    step(draft, { type: 'change', id: 'a', patch: { model: '', effort: 'high' } }),
    { type: 'apply', id: 'a' },
  )
  const ready = configuredPlan(plan, custom)!
  for (let turns = 0; turns < 4; turns++) {
    const req = turnRequest({ ...ready, root, turns, previous: turns || undefined }, [])
    assert.equal(req.model, turns % 2 ? undefined : 'original')
    assert.equal(req.effort, turns % 2 ? 'high' : 'medium')
  }
  assert.equal(plan.speakers[1].agent.model, 'original')
  assert.equal(agents[0].effort, 'medium')
  assert.equal(configuredPlan({ ...plan, limit: 1 }, custom)?.speakers[1].agent.model, 'original')
  assert.deepEqual(
    configuredPlan(plan, step(step(custom, open), { type: 'restore', id: 'a' })),
    plan,
  )
})
test('canceled, unsupported, invalid and late edits never change the saved settings', () => {
  const draft = step(initialSettings, open)
  assert.equal(step(draft, { ...open, id: 'b' }), draft)
  const bad = step(draft, { type: 'change', id: 'a', patch: { model: 'bad id' } })
  assert.equal(step(bad, { type: 'apply', id: 'a' }), bad)
  const unsupported = step(draft, { type: 'support', id: 'a', unsupported: true })
  assert.equal(step(unsupported, { type: 'apply', id: 'a' }), unsupported)
  const closed = step(unsupported, { type: 'cancel', id: 'a' })
  assert.deepEqual(closed, initialSettings)
  const next = step(closed, { ...open, id: 'b' })
  assert.equal(step(next, { type: 'support', id: 'a', unsupported: true }), next)
  assert.equal(step(next, { type: 'apply', id: 'a' }), next)
})
