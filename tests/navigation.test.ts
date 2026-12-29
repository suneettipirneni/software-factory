import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isWorkspaceDocument } from '../desktop/navigation.ts'
test('desktop allows checkout reloads only on the exact local app document', () => {
  const origin = 'http://127.0.0.1:3456'
  const doc = origin + '/'
  const pin = 'a'.repeat(24)
  for (const value of [doc, doc + '#root=' + pin, doc + '#workspace=' + pin + '&root=' + pin])
    assert.ok(isWorkspaceDocument(value, origin))
  for (const value of [
    doc + '#root=bad',
    doc + '#root=' + pin + '&root=' + pin,
    doc + '#workspace=' + pin,
    doc + 'api/state',
    doc + '?q=2',
    origin + '1/',
    'https://example.org/',
  ])
    assert.equal(isWorkspaceDocument(value, origin), false)
})

test('desktop permits only exact pinned repair and source-thread landings', () => {
  const origin = 'http://127.0.0.1:3456'
  const root = origin + '/#root=' + 'a'.repeat(24)
  const child = root + '&workspace=' + 'b'.repeat(24)
  const id = 'a860e357-1437-48aa-8aae-bbfe596ac310'
  const topic = 'branch-' + 'b'.repeat(32)
  const fix = '&repair=' + id
  const discussion = '&discussion=' + topic + '&fix=' + id
  const tree = '&tree=staged'
  for (const url of [child + tree, child + fix, root + discussion, child + discussion])
    assert.ok(isWorkspaceDocument(url, origin))
  for (const url of [
    root + tree,
    child + tree + fix,
    child + tree + discussion,
    child + tree + tree,
    child + '&tree=other',
    root + fix,
    child + fix + fix,
    child + fix + discussion,
    child + discussion + '&fix=' + id,
    child + '&discussion=' + topic,
    root + '&fix=' + id,
    root + discussion + '#other',
    root + discussion + '&path=/dir',
    child + fix + 'bad',
    child + '&repair=' + '-'.repeat(36),
  ])
    assert.equal(isWorkspaceDocument(url, origin), false)
})
