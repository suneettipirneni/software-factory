import assert from 'node:assert/strict'
import test from 'node:test'
import type { Update } from '../src/team/feed.ts'
import {
  containsReference,
  excerptLimit,
  prepareReference,
  referenceDraft,
  selectionLimit,
  submission,
  type Submission,
} from '../src/team/knowledgeDraft.ts'
import { changeLibrary } from '../src/workspace/libraryChanges.ts'
import { revisions } from '../src/workspace/knowledge.ts'
const root: Update = {
  id: 'topic',
  repo: 'app',
  channel: 'rollout',
  body: 'Which test?',
  author: 'You',
  created: Date.UTC(2026, 11, 1),
}
const post: Update = {
  ...root,
  id: 'a',
  parent: 'topic',
  author: 'Lin',
  task: 91,
  body: 'Check the cart.',
}
const other: Update = { ...post, id: 'b', author: 'Pat', body: 'Unselected text' }
const visible = [root, post, other]
const draft = referenceDraft(post, visible, 'ref')
test('only checked messages from the visible thread contribute editable, attributed content', () => {
  const selection = referenceDraft(
    post,
    [
      post,
      other,
      { ...post, id: 'elsewhere', repo: 'foreign' },
      { ...post, id: 'sibling', parent: 'unrelated' },
      { ...post, id: 'channel', channel: 'elsewhere' },
      { ...post, id: 'service', author: 'Factory' },
    ],
    'ref',
  )
  assert.deepEqual(
    selection.sources.map((s) => s.id),
    ['a', 'b'],
  )
  assert.deepEqual(
    selection.sources.map((s) => s.selected),
    [true, false],
  )
  selection.sources[0].body = 'Edited excerpt'
  const result = prepareReference(selection, 'app', visible, [])
  assert.ok(result.phase === 'ready')
  assert.equal(result.entry.body, 'Lin · #rollout · 2026-12-01 00:00 UTC · SF-91\nEdited excerpt')
  assert.equal(result.entry.repo, 'app')
  assert.equal(result.entry.kind, 'Knowledge')
  selection.sources[1].selected = true
  selection.sources[0].selected = false
  const changed = prepareReference(selection, 'app', visible, [])
  assert.ok(changed.phase === 'ready')
  assert.ok(!changed.entry.body.includes('Edited excerpt'))
  assert.ok(changed.entry.body.includes('Unselected text'))
})
test('filtered, moved or stale messages and changed scope are rejected at submission', () => {
  for (const view of [
    [],
    [root, other],
    [{ ...post, body: 'changed' }],
    [{ ...post, task: 55 }],
    [{ ...post, repo: 'elsewhere' }],
    [{ ...post, parent: 'elsewhere' }],
    [post, post],
  ])
    assert.equal(prepareReference(draft, 'app', view, []).phase, 'blocked')
  for (const project of ['All projects', '', 'another'])
    assert.equal(prepareReference(draft, project, visible, []).phase, 'blocked')
  assert.equal(
    prepareReference(referenceDraft(post, [root], 'id'), 'app', visible, []).phase,
    'blocked',
  )
})
test('clips long excerpts, requires nonempty text and enforces selection budget', () => {
  const rows = Array.from({ length: selectionLimit + 1 }, (_, i) => ({
    ...post,
    id: 'row' + i,
    body: 'a'.repeat(3000),
  }))
  const form = referenceDraft(rows[0], rows, 'id')
  assert.equal(form.sources[0].body.length, excerptLimit)
  assert.equal(form.sources[0].clipped, true)
  assert.equal(prepareReference(form, 'app', rows, []).phase, 'ready')
  for (const body of [' ', rows[0].body]) {
    form.sources[0].body = body
    assert.equal(prepareReference(form, 'app', rows, []).phase, 'blocked')
  }
  form.sources.forEach((s) => {
    s.selected = true
    s.body = 'short'
  })
  assert.equal(prepareReference(form, 'app', rows, []).phase, 'blocked')
})
test('version one survives edits and no global, same-title or identical reference is overwritten', () => {
  const result = prepareReference(draft, 'app', visible, [])
  assert.ok(result.phase === 'ready')
  const { entry } = result
  const [first] = changeLibrary([], 'app', { action: 'save', entry }, 1)
  assert.equal(first.repo, 'app')
  assert.ok(containsReference([first], entry))
  const [second] = changeLibrary(
    [first],
    'app',
    { action: 'save', entry: { ...first, body: 'Updated' } },
    2,
  )
  assert.equal(revisions(second)[0].body, entry.body)
  assert.equal(revisions(second).length, 2)
  assert.ok(!containsReference([second], entry))
  const different = { ...draft, id: 'new' }
  assert.equal(
    prepareReference({ ...different, name: 'Renamed' }, 'app', visible, [first]).phase,
    'blocked',
  )
  assert.equal(
    prepareReference(different, 'app', visible, [{ ...first, repo: undefined }]).phase,
    'blocked',
  )
  assert.equal(
    prepareReference(different, 'app', visible, [{ ...first, repo: 'another' }]).phase,
    'ready',
  )
})
test('duplicate submits and stale receipts cannot confirm a later retry', () => {
  const result = prepareReference(draft, 'app', visible, [])
  assert.ok(result.phase === 'ready')
  const initial: Submission = { phase: 'editing' }
  const save = { type: 'save' as const, entry: result.entry }
  const rejected = submission(initial, { type: 'rejected' })
  assert.equal(rejected.phase, 'editing')
  const attempt = submission(rejected, save)
  assert.equal(attempt.phase, 'saving')
  assert.equal(submission(attempt, save), attempt)
  const failed = submission(attempt, { type: 'failed', attempt })
  assert.equal(failed.phase, 'unconfirmed')
  assert.equal(submission(failed, save), failed)
  const retry = submission(failed, { type: 'retry' })
  assert.equal(submission(retry, { type: 'confirmed', attempt }), retry)
  const saved = submission(retry, { type: 'confirmed', attempt: retry })
  assert.equal(saved.phase, 'saved')
  assert.equal(submission(saved, save), saved)
})
