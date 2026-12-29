import test from 'node:test'
import assert from 'node:assert/strict'
import { treeRead } from '../src/workspace/treeRead.ts'

const hidden = { phase: 'private' } as const
const preview = { type: 'preview' } as const
test('private files require explicit preview and hiding drops pending and loaded content', () => {
  assert.equal(treeRead(hidden, { type: 'refresh' }), hidden)
  assert.equal(treeRead(hidden, { type: 'retry' }), hidden)
  const first = treeRead(hidden, preview)
  assert(first.phase === 'loading')
  assert.equal(treeRead(first, preview), first)
  const canceled = treeRead(first, { type: 'hide' })
  const late = { type: 'loaded', request: first, data: 'old' } as const
  assert.equal(treeRead(canceled, late), canceled)
  const second = treeRead(canceled, preview)
  assert(second.phase === 'loading')
  assert.equal(treeRead(second, late), second)
  const ready = treeRead(second, { type: 'loaded', request: second, data: 'fresh' })
  assert.deepEqual(ready, { phase: 'ready', data: 'fresh' })
  assert.deepEqual(treeRead(ready, { type: 'hide' }), hidden)
})
test('only the matching load can fail or complete after a retry', () => {
  const first = treeRead(hidden, preview)
  assert(first.phase === 'loading')
  const failure = { type: 'failed', request: first, message: 'too large' } as const
  const failed = treeRead(first, failure)
  assert.equal(failed.phase, 'failed')
  const retry = treeRead(failed, { type: 'retry' })
  assert(retry.phase === 'loading')
  assert.equal(treeRead(retry, failure), retry)
  assert.equal(treeRead(retry, { type: 'refresh' }), retry)
  const ready = treeRead(retry, { type: 'loaded', request: retry, data: 1 })
  assert.equal(treeRead(ready, { type: 'refresh' }).phase, 'loading')
})
