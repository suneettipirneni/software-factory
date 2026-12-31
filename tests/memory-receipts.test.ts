import { test } from 'node:test'
import assert from 'node:assert/strict'
import { teamPost } from '../shared/contracts.ts'
import { confirmedMemory, attachMemory } from '../src/team/memoryReceipt.ts'
import { promptNotes, learningContext, type Memory } from '../shared/production/learning.ts'

const root = {
  author: 'You',
  repo: 'studio',
  channel: 'general',
  body: 'I prefer lightweight forms',
  id: 'a',
  created: 1,
}
const note: Memory = {
  id: crypto.randomUUID(),
  scope: 'personal',
  kind: 'preference',
  text: 'lightweight forms',
}
test('receipts preserve concurrent reactions and reject stale, duplicated, or moved posts', () => {
  const receipt = confirmedMemory({ phase: 'save', note }, [note])
  const [result] = attachMemory([{ ...root, pinned: true }], root, receipt)
  assert.equal(result.pinned, true)
  assert.deepEqual(teamPost.parse(result).memoryReceipt, {
    phase: 'saved',
    scope: note.scope,
    id: note.id,
  })
  for (const rows of [
    [root, root],
    [result],
    [{ ...root, repo: 'new' }],
    [{ ...root, author: 'Ada' }],
    [{ ...root, body: 'changed' }],
    [{ ...root, channel: 'other' }],
    [],
  ]) {
    assert.equal(attachMemory(rows, root, receipt), rows)
  }
})
test('save, update and removal require confirmation from the scoped store', () => {
  const next: Memory = { ...note, id: crypto.randomUUID(), scope: 'project' }
  const edit = { phase: 'update', note: next, original: note } as const
  const remove = { phase: 'forget', original: note } as const
  assert.equal(confirmedMemory({ phase: 'save', note }, [next]).phase, 'unconfirmed')
  assert.equal(confirmedMemory(edit, [note, next]).phase, 'unconfirmed')
  assert.equal(confirmedMemory(edit, [next]).phase, 'updated')
  assert.equal(confirmedMemory(remove, undefined).phase, 'unconfirmed')
  assert.equal(confirmedMemory(remove, [note]).phase, 'unconfirmed')
  assert.equal(confirmedMemory(remove, []).phase, 'removed')
})
test('the prompt window reflects both scopes while retaining the full library', () => {
  const preferences = Array.from({ length: 14 }, (_, i): Memory => ({
    ...note,
    id: String(i),
    text: 'note ' + i,
    scope: i % 2 ? 'project' : 'personal',
  }))
  const context = learningContext({
    preferences,
    tools: [],
    flows: [],
    landed: 0,
    stack: [],
    stacks: [],
  })
  assert.equal(promptNotes(preferences).length, 12)
  for (const n of preferences)
    assert.equal(context.includes(JSON.stringify(n.text)), promptNotes(preferences).includes(n))
  assert.equal(preferences.length, 14)
})
