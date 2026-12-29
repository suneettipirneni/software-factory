import test from 'node:test'
import assert from 'node:assert/strict'
import { draftDialog as step } from '../src/team/draftDialog.ts'

const draft = { id: '1', repo: 'web', channel: 'general', body: 'Pending', updated: 1 }
const closed = { phase: 'closed' } as const
const review = { type: 'review', draft } as const

test('canceling discard restores the row and a completed discard returns to the list', () => {
  const list = step(closed, { type: 'show' })
  const confirming = step(list, review)
  assert.deepEqual(confirming, { phase: 'discard', draft })
  assert.deepEqual(step(confirming, { type: 'keep' }), { phase: 'list', restore: draft.id })
  assert.deepEqual(step(confirming, { type: 'discarded', draft }), list)
  assert.deepEqual(step(confirming, { type: 'close' }), closed)
})

test('closed, duplicate and stale discard events cannot change the subject', () => {
  assert.equal(step(closed, review), closed)
  const confirming = step(step(closed, { type: 'show' }), review)
  const newer = { ...draft, updated: 2 }
  assert.equal(step(confirming, { type: 'review', draft: newer }), confirming)
  assert.equal(step(confirming, { type: 'discarded', draft: newer }), confirming)
  assert.equal(step(closed, { type: 'discarded', draft }), closed)
})
