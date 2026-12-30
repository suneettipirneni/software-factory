import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordingTransition as transition, maxSeconds } from '../src/workspace/previewRecording.ts'

const first = transition({ phase: 'idle' }, { type: 'start', id: 1 })
const ending = transition(first, { type: 'stop', id: 1 })
const finish = { type: 'finish', id: 1, clip: new Blob(['clip']) } as const

test('the capture limit and stop both require a completed encoder flush', () => {
  assert.equal(first.phase, 'recording')
  assert.equal(ending.phase, 'finishing')
  assert.equal(transition(first, finish), first)
  assert.equal(transition(first, { type: 'start', id: 2 }), first)
  const tick = transition(first, { type: 'tick', id: 1, seconds: 9 })
  assert.equal(transition(tick, { type: 'tick', id: 1, seconds: 1 }), tick)
  assert.deepEqual(transition(tick, { type: 'tick', id: 1, seconds: maxSeconds }), ending)
  assert.equal(transition(ending, { type: 'stop', id: 1 }), ending)
  const complete = transition(ending, finish)
  assert.equal(complete.phase, 'ready')
  assert.equal(transition(complete, { type: 'fail', id: 1, message: 'late' }), complete)
  assert.equal(transition(complete, { type: 'start', id: 2 }), complete)
})
test('a discarded clip cannot replace a new recording or surface late errors', () => {
  for (const state of [
    first,
    ending,
    transition(ending, finish),
    transition(first, { type: 'fail', id: 1, message: 'error' }),
  ]) {
    const idle = transition(state, { type: 'discard', id: 1 })
    assert.equal(idle.phase, 'idle')
    assert.equal(transition(idle, finish), idle)
    const active = transition(idle, { type: 'start', id: 2 })
    assert.equal(transition(active, { type: 'fail', id: 1, message: 'stale' }), active)
    const next = transition(active, { type: 'stop', id: 2 })
    assert.equal(transition(next, finish), next)
    assert.equal(transition(next, { ...finish, id: 2 }).phase, 'ready')
  }
})
test('empty and oversized WebM captures never reach playback', () => {
  for (const clip of [new Blob(), new Blob([new Uint8Array(16 * 1024 * 1024 + 1)])]) {
    const state = transition(ending, { ...finish, clip })
    assert.equal(state.phase, 'failed')
    assert.equal(transition(state, finish), state)
  }
})
