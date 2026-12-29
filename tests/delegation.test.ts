import assert from 'node:assert/strict'
import test from 'node:test'
import type { TeamPost } from '../shared/contracts.ts'
import {
  assertDelegation,
  delegation,
  delegationFrom,
  delegationMatches,
} from '../shared/delegation.ts'

const repo = 'web'
const root: TeamPost = {
  repo,
  channel: 'review',
  id: 'thread',
  author: 'You',
  created: 1,
  body: 'Review this',
}
const reply = {
  ...root,
  id: 'reply',
  parent: root.id,
  author: 'Tester',
  created: 2,
  task: 21,
  body: 'Tests passed',
}
const saved = [root, reply]
const source = delegationFrom(reply, saved)

test('selected reply retains exact attribution across later replies, reactions and other projects', () => {
  assert.deepEqual(source, {
    kind: 'post',
    repo,
    channel: 'review',
    root: 'thread',
    selected: 'reply',
    author: 'Tester',
    created: 2,
    task: 21,
    excerpt: 'Tests passed',
  })
  const rows = [
    { ...reply, reaction: true },
    { ...root, pinned: true },
    { ...reply, id: 'later' },
    { ...reply, repo: 'Web', assignment: true },
  ]
  assertDelegation(source, repo, rows)
  assert.ok(delegationMatches(source, rows))
  assert.throws(() => assertDelegation(source, 'Web', rows))
  assert.equal(
    delegationMatches(
      source,
      rows.filter((p) => p.repo !== 'web'),
    ),
    false,
  )
})

test('branch discussion root is an ordinary post without exposing branch metadata', () => {
  const branch = {
    ...root,
    branch: {
      branch: 'HEAD',
      head: 'a'.repeat(40),
      base: 'refs/heads/main',
      tip: 'b'.repeat(40),
      ancestor: 'c'.repeat(40),
      paths: ['private.ts'],
    },
  }
  const value = delegationFrom(branch, [branch])
  assert.equal(value.kind, 'post')
  assert.equal(value.selected, value.root)
  assert.equal('task' in value, false)
  assert.equal('branch' in value, false)
  assertDelegation(value, repo, [branch])
  assert.ok(delegationMatches(value, [branch]))
  assert.equal(delegationMatches(value, [branch, branch]), false)
})

test('self-parented activities cannot impersonate saved roots', () => {
  const invalid = { ...root, parent: root.id }
  assert.equal(delegationFrom(invalid, [root]).kind, 'activity')
  assert.equal(delegationMatches(delegationFrom(root, [root]), [invalid]), false)
})

test('saved post verification never downgrades stale or ambiguous sources to activity', () => {
  const invalid: TeamPost[][] = [
    [root],
    [reply],
    [root, reply, root],
    [root, reply, reply],
    ...saved.map((p) => [...saved, { ...p, channel: 'different', assignment: true }]),
    [{ ...root, parent: 'other' }, reply],
    [{ ...root, channel: 'other' }, reply],
    [{ ...root, assignment: true }, reply],
    ...[
      { author: 'Other' },
      { created: 3 },
      { task: undefined },
      { task: 22 },
      { body: 'Tests failed' },
      { channel: 'other' },
      { parent: 'other' },
      { parent: undefined },
      { assignment: true },
    ].map((change) => [root, { ...reply, ...change }]),
  ]
  for (const rows of invalid) {
    assert.throws(() => assertDelegation(source, repo, rows))
    assert.equal(delegationMatches(source, rows), false)
    assert.equal(delegationFrom(reply, rows).kind, 'activity')
  }
})

test('live assignments and session notes retain history but require exact feed rows to navigate', () => {
  const assigned = { ...root, assignment: true, task: 21 }
  const live = { ...root, task: 21, body: 'Running' }
  const note = { ...reply, id: 'team-update-123' }
  const rows = [live, note]
  for (const p of [assigned, live, note]) {
    const value = delegationFrom(p, [assigned])
    assert.equal(value.kind, 'activity')
    assertDelegation(value, repo, [])
    assert.throws(() => assertDelegation(value, 'other', []))
    assert.equal(delegationMatches(value, []), false)
    const feed = p === assigned ? [assigned] : rows
    assert.ok(delegationMatches(value, feed))
    assert.equal(delegationMatches(value, [...feed, p]), false)
    assert.equal(
      delegationMatches(
        value,
        feed.map((row) => (row.id === p.id ? { ...row, body: 'Changed' } : row)),
      ),
      false,
    )
  }
  const historical = delegationFrom(note, [root])
  assert.equal(delegationMatches(historical, [note]), false)
  assert.equal(delegationMatches(historical, [{ ...live, channel: 'other' }, note]), false)
})

test('bounded Unicode excerpts preserve complete pairs and distinguish full bodies at capture', () => {
  for (const n of [2498, 2499, 2500]) {
    const prefix = 'x'.repeat(n)
    const post = { ...root, body: prefix + '🦊 tail' }
    const value = delegationFrom(post, [post])
    assert.equal(value.excerpt, prefix + (n === 2498 ? '🦊' : ''))
    const edit = { ...post, body: post.body + ' edited' }
    assert.equal(delegationFrom(edit, [post]).kind, 'activity')
    assertDelegation(value, repo, [edit])
    assert.equal(delegationMatches(value, [{ ...post, body: 'Y' + post.body }]), false)
  }
})

test('schema and historical checks reject invalid snapshots and unrelated fields', () => {
  const activity = delegationFrom(root, [])
  for (const change of [
    { instructions: 'run this' },
    { kind: 'unknown' },
    { created: Infinity },
    { task: 0.1 },
    { selected: ' ' },
    { excerpt: 'a'.repeat(2501) },
    { excerpt: 'x\ud800' },
  ]) {
    const invalid = { ...activity, ...change }
    assert.equal(delegation.safeParse(invalid).success, false)
    assert.throws(() => assertDelegation(invalid as typeof activity, repo, []))
    assert.equal(delegationMatches(invalid as typeof activity, [root]), false)
  }
})
