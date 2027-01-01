import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewTransition } from '../server/codex/sessionReview.ts'

test('only the reviewer can accept a change and every correction needs another review', () => {
  const first = reviewTransition('building', 'review')
  assert.equal(first, 'reviewing')
  const repair = reviewTransition(first, 'revise')
  assert.equal(repair, 'correcting')
  assert.equal(reviewTransition(repair, 'pass'), repair)
  const second = reviewTransition(repair, 'review')
  assert.equal(second, 'reviewing')
  assert.equal(reviewTransition(second, 'pass'), 'passed')
  assert.equal(reviewTransition('building', 'pass'), 'building')
  assert.equal(reviewTransition('building', 'revise'), 'building')
  assert.equal(reviewTransition('building', 'answer'), 'answered')
  assert.equal(reviewTransition('reviewing', 'answer'), 'reviewing')
  assert.equal(reviewTransition('correcting', 'answer'), 'correcting')
})

test('cancel any active phase and reject late results after terminal states', () => {
  for (const phase of ['building', 'correcting', 'reviewing'] as const) {
    assert.equal(reviewTransition(phase, 'stop'), 'stopped')
    assert.equal(reviewTransition(phase, 'fail'), 'failed')
    assert.equal(reviewTransition(phase, 'block'), 'blocked')
  }
  for (const phase of ['answered', 'passed', 'failed', 'blocked', 'stalled', 'stopped'] as const)
    for (const event of [
      'review',
      'revise',
      'pass',
      'stop',
      'answer',
      'fail',
      'block',
      'stall',
    ] as const)
      assert.equal(reviewTransition(phase, event), phase)
})
