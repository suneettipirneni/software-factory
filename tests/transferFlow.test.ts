import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transferFlow, type Transfer } from '../src/workspace/transferFlow.ts'
const checkout = { id: 'test', name: 'checkout', path: '/test', root: false, main: false }
test('a switch failure preserves the worktree and cannot submit a new transfer', () => {
  const start: Transfer = { phase: 'editing' }
  const creating = transferFlow(start, { type: 'submit' })
  const event = { type: 'created', checkout, result: { phase: 'staged' } } as const
  assert.equal(transferFlow(start, event), start)
  assert.equal(transferFlow(creating, { type: 'submit' }), creating)
  const ready = transferFlow(creating, event)
  assert.equal(transferFlow(ready, event), ready)
  const opening = transferFlow(ready, { type: 'open' })
  assert.equal(opening.phase, 'opening')
  const retry = transferFlow(opening, { type: 'error', message: 'connection offline' })
  assert.deepEqual(retry, { ...ready, error: 'connection offline' })
  assert.equal(transferFlow(retry, { type: 'submit' }), retry)
  assert.deepEqual(transferFlow(retry, { type: 'open' }), opening)
})
test('a failed preflight is retryable but an incomplete write is inspect-only', () => {
  const creating: Transfer = { phase: 'creating' }
  const rejected = transferFlow(creating, { type: 'error', message: 'refresh' })
  assert.deepEqual(rejected, { phase: 'editing', error: 'refresh' })
  assert.deepEqual(transferFlow(rejected, { type: 'edit' }), { phase: 'editing' })
  assert.deepEqual(transferFlow(rejected, { type: 'submit' }), creating)
  const incomplete = transferFlow(creating, {
    type: 'created',
    checkout,
    result: { phase: 'incomplete', message: 'inspect' },
  })
  assert.equal(transferFlow(incomplete, { type: 'submit' }), incomplete)
  assert.equal(transferFlow(incomplete, { type: 'open' }).phase, 'opening')
})
