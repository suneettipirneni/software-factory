import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { recordItem, stateChange } from '../shared/contracts.ts'
import {
  saveReference,
  restoreReference,
  revisions,
  duplicateName,
} from '../src/workspace/knowledge.ts'
import { buildPrompt } from '../src/workspace/buildPrompt.ts'

const legacy = recordItem.parse({
  id: 'ref',
  kind: 'Knowledge',
  name: 'Checks',
  body: 'Use unit tests',
  repo: 'local/example',
})
const profile = recordItem.parse({ id: 'role', kind: 'Agents', name: 'Tester', body: 'Read only' })

test('legacy references acquire history on edit, with no phantom date or no-op revision', () => {
  assert.equal(revisions(legacy).length, 1)
  assert.equal(revisions(legacy)[0].savedAt, undefined)
  const second = saveReference(legacy, { ...legacy, body: 'Add browser tests' }, 100)
  assert.equal(revisions(second).length, 2)
  assert.equal(saveReference(second, { ...second }, 101), second)
  assert.equal(revisions(second)[0].body, legacy.body)
  assert.equal(revisions(second)[1].savedAt, 100)
  assert.equal(legacy.history, undefined)
  const copy = saveReference(undefined, { ...second, id: 'copy' }, 110)
  assert.equal(revisions(copy).length, 1)
  assert.equal(copy.savedAt, 110)
  assert.throws(() => restoreReference(copy, 1, 120), /earlier version/)
})

test('a restored snapshot is a new revision and does not rewrite earlier prompts', () => {
  const second = saveReference(
    legacy,
    { ...legacy, name: 'Updated checks', body: 'Run integration tests' },
    200,
  )
  const prompt = buildPrompt('Audit', '', profile, undefined, [second])
  const restored = restoreReference(second, 1, 300)
  const latest = buildPrompt('Audit', '', profile, undefined, [restored])
  assert.equal(restored.id, legacy.id)
  assert.equal(restored.repo, legacy.repo)
  assert.equal(restored.restoredFrom, 1)
  assert.deepEqual(
    revisions(restored).map((r) => r.name),
    ['Checks', 'Updated checks', 'Checks'],
  )
  assert.match(prompt, /Updated checks\nRun integration tests/)
  assert.doesNotMatch(prompt, /Use unit tests/)
  assert.match(latest, /Checks\nUse unit tests/)
  assert.doesNotMatch(latest, /Run integration tests/)
  const fourth = saveReference(restored, { ...restored, body: 'Only run lightweight tests' }, 400)
  assert.equal(fourth.restoredFrom, undefined)
  assert.equal(fourth.history?.[2].restoredFrom, 1)
  assert.equal(restoreReference(fourth, 2, 500).body, second.body)
})

test('restore respects name conflicts in the same project or global scope', () => {
  const other = { ...legacy, id: 'new', name: ' checks ' }
  assert.equal(duplicateName([legacy], legacy), false)
  assert.equal(duplicateName([other], legacy), true)
  assert.equal(duplicateName([{ ...other, repo: undefined }], legacy), true)
  assert.equal(duplicateName([{ ...other, repo: 'local/elsewhere' }], legacy), false)
})

test('knowledge revisions survive state validation, SQLite and a scheduler tick', () => {
  const first = saveReference(undefined, legacy, 100)
  const edited = saveReference(first, { ...first, body: 'New test' }, 200)
  const restored = restoreReference(edited, 1, 300)
  const db = openStore('.', ':memory:')
  try {
    db.save(
      stateChange.parse({
        key: 'library',
        value: [
          restored,
          { id: 'test', name: 'Test', kind: 'Playbooks', body: 'Check the workspace' },
          {
            id: 'clock',
            name: 'Daily',
            kind: 'Automations',
            body: 'test',
            repo: 'local/example',
            cadence: 'Daily',
            enabled: true,
            next: 123,
          },
        ],
      }),
    )
    db.tick(321)
    const rows = recordItem.array().parse(db.snapshot().library)
    const saved = rows.find((r) => r.id === 'ref')!
    assert.equal(saved.savedAt, 300)
    assert.equal(saved.restoredFrom, 1)
    assert.equal(saved.history?.length, 2)
    assert.equal(saved.history?.[1].body, edited.body)
  } finally {
    db.close()
  }
})
