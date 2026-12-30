import { test } from 'node:test'
import assert from 'node:assert/strict'
import { steering } from '../server/codex/steering.ts'
import { steerRequest } from '../shared/contracts.ts'
import { randomUUID } from 'node:crypto'

function inbox(timeout = 1000, healthy = true) {
  const calls: object[] = []
  const events: object[] = []
  const agent = steering(
    'thread',
    'current',
    (data) => calls.push(data),
    (data) => {
      events.push(data)
      return healthy
    },
    timeout,
  )
  return { calls, events, ...agent }
}
test('one active instruction, matching receipt and no duplicate on HTTP retry', async () => {
  const agent = inbox()
  assert.equal(agent.canVerify(), true)
  const first = agent.submit('a', 'Inspect tests')
  assert.equal(agent.canVerify(), false)
  assert.equal(first, agent.submit('a', 'Inspect tests'))
  assert.throws(() => agent.submit('a', 'different'), /already used/)
  assert.throws(() => agent.submit('b', 'more'), /Waiting/)
  assert.deepEqual(agent.calls, [
    {
      id: 'steer:a',
      method: 'turn/steer',
      params: {
        threadId: 'thread',
        expectedTurnId: 'current',
        input: [{ type: 'text', text: 'Inspect tests' }],
      },
    },
  ])
  agent.reply('steer:other', 'current', null)
  assert.equal(agent.events.length, 0)
  agent.reply('steer:a', 'current', null)
  await first
  assert.equal(agent.canVerify(), false)
  agent.reply('steer:a', 'current', null)
  await agent.submit('a', 'Inspect tests')
  assert.equal(agent.events.length, 1)
  assert.equal(agent.calls.length, 1)
})
test('negative response leaves the turn available and stop rejects outstanding steering', async () => {
  const agent = inbox()
  const first = agent.submit('a', 'no')
  agent.reply('steer:a', null, { message: 'rejected' })
  await assert.rejects(first, /rejected/)
  const second = agent.submit('b', 'ok')
  agent.close()
  await assert.rejects(second, /ended/)
  agent.reply('steer:b', 'current', null)
  assert.equal(agent.events.length, 0)
  assert.throws(() => agent.submit('c', 'no'), /ended/)
})
test('uncertain delivery blocks competing sends and reconciles a late receipt', async () => {
  const agent = inbox(10)
  await assert.rejects(agent.submit('a', 'one'), /unconfirmed/)
  assert.throws(() => agent.submit('b', 'two'), /Waiting/)
  agent.reply('steer:a', 'current', null)
  await agent.submit('a', 'one')
  assert.equal(agent.calls.length, 1)
  assert.equal(agent.events.length, 1)
})
test('wrong turn or failed journal cannot confirm delivery', async () => {
  for (const healthy of [true, false]) {
    const agent = inbox(500, healthy)
    const receipt = agent.submit('a', 'one')
    agent.reply('steer:a', healthy ? 'different' : 'current', null)
    await assert.rejects(receipt, /verify/)
    assert.equal(agent.events.length, healthy ? 0 : 1)
  }
})
test('steering only accepts bounded text and never changes runtime policy', () => {
  const base = { id: randomUUID(), requestId: randomUUID(), text: 'test' }
  assert.equal(steerRequest.safeParse(base).success, true)
  for (const patch of [
    { text: '   ' },
    { text: 'x'.repeat(16001) },
    { access: 'workspace-write' },
    { model: 'another' },
    { id: 'unknown' },
  ])
    assert.equal(steerRequest.safeParse({ ...base, ...patch }).success, false)
})

test('late rejection replaces the pending receipt without a second write', async () => {
  const agent = inbox(10)
  await assert.rejects(agent.submit('a', 'one'), /unconfirmed/)
  agent.reply('steer:a', null, { message: 'late rejection' })
  assert.throws(() => agent.submit('a', 'one'), /rejected/)
  assert.equal(agent.calls.length, 1)
  assert.equal(agent.events.length, 0)
})

test('a blocker answer is single-use and retries cannot change or drop its question', async () => {
  const agent = inbox()
  const id = randomUUID(),
    next = randomUUID()
  assert.throws(() => agent.submit('a', 'Yes', id), /no longer/)
  agent.observeNote({ id, kind: 'blocker' })
  const accepted = agent.submit('a', 'Yes', id)
  assert.equal(agent.submit('a', 'Yes', id), accepted)
  assert.throws(() => agent.submit('a', 'Yes'), /already used/)
  assert.throws(() => agent.submit('a', 'Yes', next), /already used/)
  agent.observeNote({ id: next, kind: 'blocker' })
  agent.reply('steer:a', 'current', null)
  await accepted
  await agent.submit('a', 'Yes', id)
  assert.equal(agent.calls.length, 1)
  assert.deepEqual(agent.events, [
    { type: 'turn.steered', requestId: 'a', text: 'Yes', blockerId: id },
  ])
  assert.throws(() => agent.submit('b', 'Yes', id), /no longer/)
  const second = agent.submit('b', 'No', next)
  agent.reply('steer:b', 'current', null)
  await second
  assert.throws(() => agent.submit('c', 'No', next), /no longer/)
  assert.equal(agent.calls.length, 2)
})

test('stale, rejected and late blocker answers cannot acknowledge a replacement', async () => {
  const agent = inbox(10)
  const id = randomUUID()
  agent.observeNote({ id, kind: 'blocker' })
  const attempt = agent.submit('a', 'test', id)
  agent.reply('steer:a', null, 'failed')
  await assert.rejects(attempt, /rejected/)
  await assert.rejects(agent.submit('b', 'test', id), /unconfirmed/)
  agent.reply('steer:b', 'current', null)
  await agent.submit('b', 'test', id)
  assert.throws(() => agent.submit('b', 'test'), /already used/)
  assert.equal(agent.events.length, 1)
  const newer = randomUUID()
  agent.observeNote({ id: newer, kind: 'blocker' })
  agent.observeNote({ id: randomUUID(), kind: 'progress' })
  assert.throws(() => agent.submit('c', 'test', newer), /no longer/)
  assert.equal(agent.calls.length, 2)
})
