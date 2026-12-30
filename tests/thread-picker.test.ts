import test from 'node:test'
import assert from 'node:assert/strict'
import {
  initialPicker,
  pickMessage,
  appendPassage,
  passageTransition,
  type PassageFields,
} from '../src/goals/threadPicker.ts'
import { threadSelection } from '../src/goals/teamBrief.ts'
import { assertGoalSource } from '../shared/goalSource.ts'

const root = {
  repo: 'shop',
  id: 'r',
  author: 'You',
  channel: 'engineering',
  created: 1,
  body: 'Excluded\r\nCart 🛒',
}
const reply = {
  ...root,
  author: 'Tester',
  id: 'a',
  parent: 'r',
  body: 'stable' + '.'.repeat(8000) + 'stable',
}
const posts = [root, reply]
const thread = threadSelection(root, posts)!
test('multiple exact selections preserve raw CRLF offsets and distinguish repeated passages', () => {
  const initial = initialPicker(thread)
  const edit = pickMessage(thread, initial, { type: 'edit', id: 'r' })
  const clipped = pickMessage(thread, edit, { type: 'select', id: 'r', start: 9, end: 16 })
  assert.equal(clipped.source.messages[0].body, 'Cart 🛒')
  assert.equal(clipped.source.messages[0].excerptStart, 10)
  const second = pickMessage(thread, clipped, { type: 'edit', id: 'a' })
  const both = pickMessage(thread, second, { type: 'select', id: 'a', start: 8006, end: 8012 })
  assert.equal(both.source.messages[1].excerptStart, 8006)
  assertGoalSource(both.source, root.repo, posts)
  assert.throws(() =>
    assertGoalSource(both.source, root.repo, [root, { ...reply, body: reply.body.slice(0, -1) }]),
  )
  const restore = pickMessage(thread, both, { type: 'include', id: 'r' })
  assert.deepEqual(restore.source.messages[0], initial.source.messages[0])
  assert.equal(restore.source.messages[1].body, 'stable')
  assert.deepEqual(pickMessage(thread, both, { type: 'remove', id: 'a' }).source, clipped.source)
})
test('reject an invalid selection without discarding the last applied excerpt', () => {
  const initial = initialPicker(thread)
  assert.equal(pickMessage(thread, initial, { type: 'remove', id: 'r' }), initial)
  assert.equal(pickMessage(thread, initial, { type: 'include', id: 'a' }), initial)
  const editing = pickMessage(thread, initial, { type: 'edit', id: 'r' })
  for (const [start, end] of [
    [0, 0],
    [8, 9],
    [9, 15],
    [15, 16],
    [-1, 2],
    [0, 200],
    [1.2, 4],
  ]) {
    const invalid = pickMessage(thread, editing, { type: 'select', id: 'r', start, end })
    assert.equal(invalid.source, initial.source)
    assert.ok(invalid.editor.phase === 'selecting' && invalid.editor.error)
  }
  assert.equal(pickMessage(thread, editing, { type: 'select', id: 'a', start: 0, end: 2 }), editing)
  const canceled = pickMessage(thread, editing, { type: 'cancel', id: 'r' })
  assert.deepEqual(canceled, initial)
  assert.equal(
    pickMessage(thread, canceled, { type: 'select', id: 'r', start: 1, end: 2 }),
    canceled,
  )
  const other = pickMessage(thread, initial, { type: 'edit', id: 'a' })
  const invalid = pickMessage(thread, other, { type: 'select', id: 'a', start: 0, end: 8000 })
  assert.ok(invalid.editor.phase === 'selecting' && invalid.editor.error)
  assert.equal(invalid.source, initial.source)
  assert.equal(threadSelection(root, [...posts, root]), undefined)
})
test('criteria are appended as a single line without silently changing or overflowing existing work', () => {
  assert.deepEqual(appendPassage('checks', 'Existing', 'First\r\nsecond'), {
    phase: 'ready',
    value: 'Existing\nFirst second',
  })
  assert.deepEqual(appendPassage('instructions', 'Prior', 'First\nsecond'), {
    phase: 'ready',
    value: 'Prior\n\nFirst\nsecond',
  })
  for (const [prior, text] of [
    ['A', 'A'],
    ['', 'b'.repeat(501)],
    ['x\n'.repeat(12), 'Next'],
    ['', ' '],
  ])
    assert.equal(appendPassage('checks', prior, text).phase, 'rejected')
  assert.equal(appendPassage('instructions', 'x'.repeat(15999), 'Next').phase, 'rejected')
})

test('copy receipts can undo only the current insertion and never overwrite edits', () => {
  const start: PassageFields = {
    fields: { instructions: 'Keep this.', checks: 'Existing check' },
    receipt: { phase: 'idle' },
  }
  const append = { type: 'append', field: 'checks', body: 'Verify\n  this.', id: 'root' } as const
  const added = passageTransition(start, append)
  const undo = { type: 'undo', receipt: added.receipt } as const
  assert.equal(added.fields.checks, 'Existing check\nVerify this.')
  assert.deepEqual(passageTransition(added, undo), start)
  const duplicate = passageTransition(added, append)
  assert.equal(duplicate.receipt.phase, 'rejected')
  assert.equal(duplicate.fields, added.fields)
  for (const state of [
    duplicate,
    passageTransition(added, { type: 'selection' }),
    passageTransition(added, { type: 'edit', field: 'checks', value: 'My changes' }),
    passageTransition(start, append),
  ]) {
    assert.equal(passageTransition(state, undo), state)
  }
})
