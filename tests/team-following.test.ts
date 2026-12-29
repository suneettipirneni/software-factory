import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../server/storage.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  updateFollows,
  threadKey,
  subscriptions,
  followedThreads,
  readOnVisit,
} from '../src/team/following.ts'
import { markNotices, noticeKey, notices, type Update } from '../src/team/feed.ts'
import { stateChange } from '../shared/contracts.ts'
import { planMerge } from '../src/workspace/mergeRecords.ts'
import type { Task } from '../src/tasks/types.ts'

const root: Update = {
  id: 'a',
  repo: 'app',
  channel: 'general',
  author: 'You',
  created: 1,
  body: 'Question',
}
const first: Update = { ...root, id: 'b', parent: root.id, author: 'Lee', created: 2 }
const second: Update = { ...first, id: 'c', created: 3 }
const key = threadKey(root.channel, root.id)
const ids = new Set([key])
const thread = { channel: root.channel, parent: root.id }
function list(rows: Update[], read: string[] = []) {
  return followedThreads(
    'app',
    rows,
    ids,
    notices(rows).filter((p) => !read.includes(noticeKey(p))),
  )
}
test('checkout snapshots preserve other projects and reject invalid or duplicate follows', () => {
  const mine = updateFollows([], 'app', root, true)
  const other = { ...root, repo: 'other' }
  const rows = updateFollows(mine, 'other', other, true)
  const saved = stateChange.parse({ key: 'teamFollows', value: JSON.parse(JSON.stringify(rows)) })
  assert.ok(saved.key === 'teamFollows')
  assert.deepEqual(subscriptions(saved.value, 'app'), ids)
  assert.deepEqual(subscriptions(saved.value, 'other'), ids)
  assert.deepEqual(subscriptions([], 'app'), new Set())
  assert.equal(updateFollows(rows, 'app', other, false), rows)
  assert.equal(updateFollows(rows, 'app', first, true), rows)
  assert.equal(updateFollows(rows, 'app', root, true), rows)
  assert.deepEqual(updateFollows(rows, 'other', other, false), mine)
  for (const value of [
    [...rows, rows[0]],
    [{ ...mine[0], repo: 'foreign' }],
    [{ ...mine[0], root: '' }],
  ])
    assert.equal(stateChange.safeParse({ key: 'teamFollows', value }).success, false)
  assert.notEqual(threadKey('a/b', 'c'), threadKey('a', 'b/c'))
  assert.equal(
    list([root, { ...first, repo: 'other' }, { ...first, channel: 'else' }]).get(key)?.state,
    'caught-up',
  )
  assert.equal(list([first]).size, 0)
  assert.equal(followedThreads('app', [root, first], subscriptions([], 'app'), [first]).size, 0)
})
test('merging a concurrent follow and unfollow never resurrects the removed thread', () => {
  const base = updateFollows([], 'app', root, true)
  const added = updateFollows(base, 'app', { ...root, id: 'new' }, true)
  for (const [local, remote] of [
    [[], added],
    [added, []],
  ]) {
    assert.deepEqual(planMerge('teamFollows', base, local, remote), {
      phase: 'mergeable',
      rows: added.slice(1),
      local: 1,
      remote: 1,
    })
  }
  assert.deepEqual(planMerge('teamFollows', base, [], []), {
    phase: 'mergeable',
    rows: [],
    local: 0,
    remote: 0,
  })
})
test('channel browsing preserves watched replies, thread catch-up reads only its own responses in order', () => {
  const other = { ...first, id: 'other', parent: 'different' }
  const rows = [
    root,
    first,
    { ...first, id: 'mine', author: 'You' },
    second,
    { ...second, id: 'note', author: 'Factory' },
    other,
  ]
  const all = list(rows)
  const unread = notices(rows)
  assert.deepEqual(all.get(key)?.unread, [first, second])
  assert.deepEqual(readOnVisit(unread, { channel: 'general' }, all), [other])
  const seen = markNotices([], readOnVisit(unread, thread, all))
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), [noticeKey(second), noticeKey(first)])
  assert.equal(list(rows, seen).get(key)?.state, 'caught-up')
  const late = { ...second, id: 'late' }
  assert.deepEqual(list([...rows, late], seen).get(key)?.unread, [late])
  assert.deepEqual(readOnVisit(unread, { channel: 'general' }, new Map()), unread)
})
test('resolution and archive silence catch-up until reopening, omitted roots do not leak responses', () => {
  for (const phase of ['Resolved', 'Closed'] as const) {
    const t = list([{ ...root, phase }, first]).get(key)
    assert.equal(t?.state, phase === 'Resolved' ? 'resolved' : 'archived')
    assert.deepEqual(t?.unread, [])
  }
  assert.equal(list([{ ...root, phase: 'Open' }, first]).get(key)?.state, 'unread')
  assert.equal(list([{ ...root, repo: 'other' }, first]).size, 0)
})
test('handoffs track current pipeline status, ignore superseded work and surface new versions', () => {
  const work: Task = {
    repo: 'app',
    id: 1,
    title: 'Review',
    profile: 'Lee',
    agent: 'Codex',
    source: 'Codex',
    stage: 'Done',
    seconds: 0,
    entries: [],
    branch: 'main',
    goal: 'plan',
  }
  const start: Update = { ...root, work, phase: 'Handed off' }
  const old: Update = { ...first, work, phase: 'Handed off' }
  const current: Update = { ...second, work: { ...work, id: 3, stage: 'Review' }, phase: 'Review' }
  const seen = markNotices([], [current])
  assert.deepEqual(list([start, old, current]).get(key)?.unread, [current])
  assert.equal(list([start, old, current], seen).get(key)?.state, 'caught-up')
  assert.equal(list([start, old, { ...current, phase: 'Blocked' }], seen).get(key)?.state, 'unread')
  assert.equal(list([start, old, { ...current, phase: 'Closed' }]).get(key)?.state, 'archived')
  assert.equal(list([start, old, { ...current, goalState: 'stopped' }]).get(key)?.state, 'archived')
})

test('SQLite relaunch restores follows, rejects a stale removal and isolates worktrees', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-follows-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'root.sqlite')
  const open = () => openStore(dir, file, undefined, 'runner')
  const rows = updateFollows([], 'app', root, true)
  const store = open()
  try {
    assert.equal(
      store.compareAndSave({ key: 'teamFollows', value: rows }, 'missing').phase,
      'saved',
    )
  } finally {
    store.close()
  }
  assert.throws(() => openStore(dir, file, undefined, 'different'), /different checkout/)
  const worktree = openStore(dir, join(dir, 'worktree.sqlite'), undefined, 'other')
  try {
    assert.equal(worktree.snapshot().teamFollows, undefined)
  } finally {
    worktree.close()
  }
  const reopened = open()
  try {
    assert.deepEqual(reopened.snapshot().teamFollows, rows)
    const remove = { key: 'teamFollows' as const, value: [] }
    const stale = reopened.compareAndSave(remove, 'missing')
    assert.equal(stale.phase, 'conflict')
    assert.equal(reopened.compareAndSave(remove, stale.revision).phase, 'saved')
  } finally {
    reopened.close()
  }
  const final = open()
  try {
    assert.deepEqual(final.snapshot().teamFollows, [])
  } finally {
    final.close()
  }
})
