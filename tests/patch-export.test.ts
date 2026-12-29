import assert from 'node:assert/strict'
import test from 'node:test'
import { selection, transition } from '../src/workspace/patchExportFlow.ts'
import type { TreeFile } from '../shared/tree.ts'
test('patch exports require review and reject overlapping changes', () => {
  const file: TreeFile = { id: 'one', path: 'one', status: 'Modified', scope: 'staged' }
  const reviewed = { one: 'hash', two: 'other' }
  assert.equal(selection([], reviewed).phase, 'blocked')
  assert.equal(selection([file], {}).phase, 'blocked')
  assert.equal(
    selection([file, { ...file, id: 'two', scope: 'unstaged' }], reviewed).phase,
    'blocked',
  )
  assert.equal(selection([{ ...file, status: 'Conflict' }], reviewed).phase, 'blocked')
  assert.deepEqual(selection([file], reviewed), {
    phase: 'ready',
    request: { action: 'export', scope: 'staged', files: [{ id: 'one', revision: 'hash' }] },
  })
})
test('patch download requires confirmation, ignores late completion and allows retry', () => {
  const idle = { phase: 'idle' } as const
  assert.equal(transition(idle, { type: 'verify' }), idle)
  const confirm = transition(idle, { type: 'open' })
  const busy = transition(confirm, { type: 'verify' })
  assert.equal(transition(busy, { type: 'verify' }), busy)
  const canceled = transition(busy, { type: 'cancel' })
  assert.equal(transition(canceled, { type: 'downloaded' }), canceled)
  const failure = transition(busy, { type: 'failed', message: 'stale' })
  assert.equal(failure.phase, 'failed')
  const retry = transition(failure, { type: 'verify' })
  assert.equal(retry.phase, 'verifying')
  assert.deepEqual(transition(retry, { type: 'downloaded' }), idle)
})
test('new files require a review token and cannot join a tracked bundle', () => {
  const file: TreeFile = { id: 'one', path: 'index.ts', scope: 'untracked', status: 'Untracked' }
  assert.equal(selection([file], {}).phase, 'blocked')
  assert.equal(selection([file], { one: 'hash' }).phase, 'ready')
  assert.equal(
    selection([file, { ...file, id: 'two', scope: 'staged' }], { one: 'hash', two: 'other' }).phase,
    'blocked',
  )
})

test('combine reviewed changes only when the selected paths have independent bases', () => {
  const files: TreeFile[] = [
    { id: 'one', scope: 'unstaged', path: 'cart.ts', status: 'Modified' },
    { id: 'two', scope: 'untracked', path: 'cart.test.ts', status: 'Untracked' },
  ]
  const tokens = { one: 'first', two: 'second' }
  const state = selection(files, tokens)
  assert.equal(state.phase, 'ready')
  assert.equal(state.request.scope, 'combined')
  assert.equal(selection(files, { one: 'first' }).phase, 'blocked')
  assert.equal(
    selection(files, tokens, [...files, { ...files[0], id: 'hidden', scope: 'staged' }]).phase,
    'blocked',
  )
  assert.equal(
    selection([files[0], { ...files[1], path: 'Cart.ts/details' }], tokens).phase,
    'blocked',
  )
})
