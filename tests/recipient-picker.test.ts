import assert from 'node:assert/strict'
import test from 'node:test'
import { pickRecipients, prepareRecipients, profileChoices } from '../src/team/pickRecipients.ts'
import { channelAsk } from '../src/team/channelAsk.ts'
import type { RecordItem } from '../shared/contracts.ts'

const agents: RecordItem[] = ['Lee', 'Lee Chen', 'Jo'].map((name, i) => ({
  id: String(i),
  name,
  kind: 'Agents',
  repo: 'store',
  body: '',
}))
const profiles = profileChoices('store', agents)
function selection(draft: string) {
  const snapshot = { draft, profiles }
  const state = pickRecipients({ phase: 'closed' }, { type: 'open', snapshot })
  return { state, snapshot }
}

test('ordered recipients produce exactly the speakers shown in the draft and support removal', () => {
  const { state, snapshot } = selection('@Lee Chen @Jo Verify the code\n\n`@Lee`')
  const next = pickRecipients(state, { type: 'reverse' })
  assert.equal(pickRecipients(next, { type: 'toggle', id: '0' }), next)
  assert.equal(pickRecipients(next, { type: 'toggle', id: 'missing' }), next)
  const result = prepareRecipients(next, snapshot)
  assert.equal(result.phase, 'ready')
  assert.equal(result.body, '@Jo @Lee Chen Verify the code\n\n`@Lee`')
  const ask = channelAsk('store', 'general', result.body, agents, true, false)
  assert.equal(ask.phase, 'ready')
  assert.deepEqual(
    ask.plan.speakers.map((s) => s.agent.id),
    ['2', '1'],
  )
  const none = pickRecipients(pickRecipients(next, { type: 'toggle', id: '1' }), {
    type: 'toggle',
    id: '2',
  })
  assert.deepEqual(prepareRecipients(none, snapshot), {
    phase: 'ready',
    names: [],
    body: 'Verify the code\n\n`@Lee`',
  })
})

test('stale changes, unknown names, overflow and longer name collisions never rewrite a draft', () => {
  const { state, snapshot } = selection('Keep this text')
  assert.equal(prepareRecipients(state, { ...snapshot, draft: 'changed' }).phase, 'blocked')
  assert.equal(
    prepareRecipients(state, { ...snapshot, profiles: profiles.slice(1) }).phase,
    'blocked',
  )
  const closed = pickRecipients(state, { type: 'close' })
  assert.equal(pickRecipients(closed, { type: 'toggle', id: '0' }), closed)
  assert.equal(prepareRecipients(closed, snapshot).phase, 'closed')
  for (const draft of ['Chen confirm', '@Missing question', 'a'.repeat(9000)]) {
    const { state, snapshot } = selection(draft)
    assert.equal(
      prepareRecipients(pickRecipients(state, { type: 'toggle', id: '0' }), snapshot).phase,
      'blocked',
    )
  }
})
test('a foreign profile cannot be selected and duplicates are unavailable', () => {
  assert.deepEqual(profileChoices('elsewhere', agents), [])
  assert.deepEqual(
    profileChoices('store', [...agents, { ...agents[0], id: 'extra' }]),
    agents.slice(1),
  )
  assert.deepEqual(
    profileChoices('store', [...agents, { ...agents[0], name: 'Other' }]),
    agents.slice(1),
  )
})
