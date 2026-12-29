import { test } from 'node:test'
import assert from 'node:assert/strict'
import { saveDecision as step, type Conflicts } from '../src/workspace/saveDecision.ts'

const conflicts: Conflicts = [
  {
    snapshot: { key: 'projects', value: ['client'] },
    revision: 'new',
    plan: { phase: 'mergeable', local: 1, remote: 1, rows: ['client', 'api'] },
  },
]
const review = { phase: 'review' } as const
const merge = { type: 'merge', conflicts } as const
const confirm = { type: 'confirm-discard', conflicts } as const

test('a discard must be confirmed for the exact pending changes', () => {
  const discard = { type: 'discard', conflicts } as const
  assert.equal(step(review, discard), review)
  const checking = step(review, confirm)
  assert.equal(step(checking, merge), checking)
  assert.deepEqual(step(checking, { type: 'cancel' }), review)
  const hidden = step(checking, { type: 'hide' })
  assert.equal(step(hidden, discard), hidden)
  assert.deepEqual(step(hidden, { type: 'show' }), review)
  const newer = conflicts.slice()
  assert.equal(step(checking, { type: 'updated', conflicts: newer }).phase, 'failed')
  assert.equal(step(checking, { type: 'discard', conflicts: newer }).phase, 'failed')
  assert.deepEqual(step(checking, discard), { phase: 'saving', operation: 'discard', conflicts })
})

test('a failed merge can retry without accepting stale completions', () => {
  const first = step(review, merge)
  assert(first.phase === 'saving')
  assert.equal(step(first, merge), first)
  assert.equal(step(first, { type: 'hide' }), first)
  const error = { type: 'failed', request: first, message: 'Unavailable' } as const
  const failed = step(first, error)
  assert.equal(failed.phase, 'failed')
  const retry = step(failed, merge)
  assert(retry.phase === 'saving')
  assert.equal(step(retry, error), retry)
  assert.equal(step(retry, { type: 'reloading', request: first }), retry)
  const done = step(retry, { type: 'reloading', request: retry })
  assert.equal(done.phase, 'reloading')
  assert.equal(step(done, merge), done)
})

test('a manual conflict prevents merging the whole selection', () => {
  const manual: Conflicts = [
    ...conflicts,
    {
      snapshot: { key: 'preferences', value: [] },
      revision: 'new',
      plan: { phase: 'manual', reason: 'Review these settings.' },
    },
  ]
  assert.equal(step(review, { type: 'merge', conflicts: manual }), review)
  assert.equal(step(review, { type: 'merge', conflicts: [] }), review)
})
