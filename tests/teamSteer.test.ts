import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canGuide, ownsDraft, steeringDelivery } from '../src/transcript/steeringDelivery.ts'
import type { Task } from '../src/tasks/types.ts'

const task: Task = {
  id: 7,
  title: 'Verify',
  stage: 'Building',
  source: 'Codex',
  agent: 'Codex',
  repo: 'local',
  branch: 'main',
  seconds: 8,
  following: true,
  job: 'run',
  steerableJob: 'run',
  entries: [],
}

test('Team only offers direct guidance to the matching live interactive job', () => {
  assert.ok(canGuide(task))
  for (const off of [
    { job: 'replacement' },
    { steerableJob: undefined },
    { following: false },
    { source: 'Local' as const },
    { side: true },
    { goal: 'one' },
    { handoff: { from: 'Lead', channel: 'work', topic: 'test', turn: 1, limit: 2 } },
  ])
    assert.equal(canGuide({ ...task, ...off }), false)
})

test('Team and inspector compete for one slot, and only the sender can acknowledge its own draft', () => {
  for (const owner of ['team', 'inspector'] as const) {
    const other = owner === 'team' ? 'inspector' : 'team'
    const delivery = steeringDelivery()
    const clears: string[] = []
    const a = delivery.begin('run', owner, 'check coverage', (text) => clears.push(text))!
    assert.equal(delivery.begin('run', owner, a.text, assert.fail), undefined)
    assert.equal(delivery.begin('run', other, a.text, assert.fail), undefined)
    const received: Task = {
      ...task,
      entries: [{ kind: 'user', steeringId: a.requestId, text: a.text }],
    }
    assert.equal(delivery.transition('run', { type: 'observe', task: received }), 'accepted')
    const b = delivery.begin('run', other, 'another', assert.fail)!
    assert.equal(delivery.transition('run', { type: 'accept', attempt: a }), 'stale')
    assert.equal(delivery.transition('run', { type: 'observe', task: received }), 'waiting')
    assert.equal(delivery.read('run'), b)
    assert.deepEqual(clears, [a.text])
  }
})
test('uncertain retry reuses the receipt ID and cannot acknowledge a changed draft or newer job', () => {
  const delivery = steeringDelivery()
  const phases: string[] = []
  const unsubscribe = delivery.subscribe(() => phases.push(delivery.read('run')?.phase ?? 'idle'))
  const first = delivery.begin('run', 'team', 'first', assert.fail)!
  assert.equal(delivery.transition('run', { type: 'uncertain', attempt: first }), 'uncertain')
  assert.equal(delivery.begin('run', 'inspector', 'first', assert.fail), undefined)
  assert.equal(delivery.begin('run', 'team', 'different', assert.fail), undefined)
  let draft = 'different'
  assert.equal(ownsDraft(undefined, 'run', 'team', 'first'), false)
  assert.equal(ownsDraft({ job: 'new', draft: 'first' }, 'run', 'team', 'first'), false)
  assert.equal(ownsDraft({ job: 'run', draft: 'first' }, 'run', 'team', 'first'), true)
  assert.equal(
    delivery.transition('run', { type: 'accept', attempt: delivery.read('run')! }),
    'stale',
  )
  const retry = delivery.begin('run', 'team', 'first', (text) => {
    if (ownsDraft({ job: 'run', draft }, 'run', 'team', text)) draft = ''
  })!
  assert.equal(retry.requestId, first.requestId)
  assert.equal(delivery.transition('run', { type: 'reject', attempt: first }), 'stale')
  assert.equal(
    delivery.transition('run', {
      type: 'observe',
      task: { ...task, job: 'new', following: false },
    }),
    'stale',
  )
  assert.equal(delivery.transition('run', { type: 'accept', attempt: retry }), 'accepted')
  assert.equal(draft, 'different')
  unsubscribe()
  assert.deepEqual(phases, ['sending', 'uncertain', 'sending', 'idle'])
})
test('rejected or closed turns preserve the draft and ignore late acceptance', () => {
  const delivery = steeringDelivery()
  assert.equal(delivery.begin('run', 'team', ' ', assert.fail), undefined)
  assert.equal(delivery.begin('run', 'team', 'x'.repeat(16001), assert.fail), undefined)
  const first = delivery.begin('run', 'team', 'keep', assert.fail)!
  assert.equal(delivery.transition('run', { type: 'reject', attempt: first }), 'rejected')
  const next = delivery.begin('run', 'team', 'keep', assert.fail)!
  assert.notEqual(next.requestId, first.requestId)
  assert.equal(
    delivery.transition('run', { type: 'observe', task: { ...task, following: false } }),
    'closed',
  )
  assert.equal(delivery.transition('run', { type: 'accept', attempt: next }), 'stale')
})
