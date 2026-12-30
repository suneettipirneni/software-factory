import assert from 'node:assert/strict'
import test from 'node:test'
import type { TeamPost } from '../shared/contracts.ts'
import type { Delegation } from '../shared/delegation.ts'
import type { Task } from '../src/tasks/types.ts'
import { buildFeed, type Update } from '../src/team/feed.ts'
import { delegate, sourceState } from '../src/team/delegate.ts'

const repo = 'site'
const root: TeamPost = {
  repo,
  id: 'issue',
  author: 'You',
  created: 1,
  channel: 'review',
  body: 'Review login',
}
const reply = {
  ...root,
  id: 'comment',
  parent: root.id,
  author: 'Lead',
  created: 2,
  body: 'Check cookies',
}
const posts = [root, reply]
const pin = delegate(reply, posts, posts).delegation
function task(id: number, delegation?: Delegation): Task {
  return {
    id,
    repo,
    stage: 'Building',
    title: 'Task ' + id,
    profile: 'Tester',
    agent: 'Codex',
    branch: 'main',
    source: 'Codex',
    job: 'job-' + id,
    createdAt: id,
    seconds: 0,
    entries: [],
    following: true,
    delegation,
  }
}
function feed(tasks: Task[], saved: TeamPost[] = posts) {
  return buildFeed(repo, saved, tasks, [])
}
function sessions(rows: Update[]) {
  return rows
    .filter((p) => p.work)
    .sort((a, b) => a.task! - b.task!)
    .map((p) => [p.id, p.parent])
}
function next(id: number, tasks: Task[], from: string, saved: TeamPost[] = posts) {
  const rows = feed(tasks, saved)
  return task(
    id,
    delegate(
      rows.find((p) => p.id === from)!,
      rows,
      saved,
    ).delegation,
  )
}
const first = task(10, pin)
const second = next(11, [first], 'session-10')
const third = next(12, [first, second], 'session-11')
const chain = [third, second, first]

test('nested delegations survive out-of-order recovery and streaming without redirecting exact excerpt navigation', () => {
  const running = { ...first, entries: [{ kind: 'assistant' as const, text: 'Investigating' }] }
  const rows = feed([third, running, second])
  assert.deepEqual(
    sessions(rows),
    [10, 11, 12].map((id) => ['session-' + id, root.id]),
  )
  assert.equal(rows.find((p) => p.id === 'session-10')?.body, first.title)
  assert.equal(sourceState(second.delegation!, repo, rows, posts).phase, 'linked')
  assert.equal(sourceState(third.delegation!, repo, rows, posts).phase, 'linked')
  const active = task(19)
  const child = next(20, [active], 'session-19', [])
  assert.equal(feed([child, { ...active, entries: running.entries }], [])[1].parent, 'session-19')
})

test('missing, stale, duplicate and foreign sources detach every dependent session', () => {
  for (const saved of [
    [],
    [root],
    [reply],
    [root, { ...reply, body: 'A different message' }],
    [root, reply, reply],
    [root, root, reply],
    [{ ...root, channel: 'other' }, reply],
    [root, { ...reply, repo: 'another' }],
    [{ ...root, parent: 'elsewhere' }, reply],
    [...posts, { ...root, assignment: true, task: 10 }],
  ]) {
    assert.deepEqual(
      sessions(feed(chain, saved)),
      [10, 11, 12].map((id) => ['session-' + id, undefined]),
    )
  }
  for (const change of [{ createdAt: 1234 }, { profile: 'Reviewer' }]) {
    assert.deepEqual(sessions(feed([third, second, { ...first, ...change }])), [
      ['session-10', root.id],
      ['session-11', undefined],
      ['session-12', undefined],
    ])
  }
  const collision = { ...root, id: 'session-10' }
  assert.ok(sessions(feed(chain, [...posts, collision])).every(([, parent]) => !parent))
  assert.ok(sessions(feed([third, second])).every(([, parent]) => !parent))
})

test('legacy assignment IDs, timestamps and destinations cannot replace a delegated route', () => {
  const legacy = {
    ...root,
    assignment: true,
    task: 10,
    id: 'other',
    channel: 'wrong',
    parent: 'wrong',
    created: 999,
  }
  for (const record of [legacy, { ...legacy, channel: root.channel, parent: root.id }]) {
    const rows = feed(chain, [...posts, record])
    assert.deepEqual(rows, feed(chain))
  }
  const foreign = { ...first, delegation: { ...pin, repo: 'another' } }
  const row = feed([foreign], [...posts, legacy]).find((p) => p.work)!
  assert.deepEqual(
    [row.parent, row.created, row.id, row.channel],
    [undefined, 10, 'session-10', 'engineering'],
  )
})

test('a journal reply follows its owner when an ancestor goes stale and cannot keep a child attached', () => {
  const update = {
    source: second.id,
    job: second.job!,
    repo,
    kind: 'finding' as const,
    body: 'Missing test',
    created: 20,
    author: 'Tester',
    id: 'note',
  }
  const speaker = {
    ...second,
    entries: [{ kind: 'status' as const, text: update.body, teamUpdate: update }],
  }
  const child = next(21, [speaker, first], 'team-update-note')
  const tasks = [child, speaker, first]
  assert.equal(feed(tasks).find((p) => p.task === 21)?.parent, root.id)
  const stale = feed(tasks, [root])
  assert.equal(stale.find((p) => p.reply)?.parent, 'session-11')
  assert.equal(stale.find((p) => p.task === 21)?.parent, undefined)
  assert.equal(feed([child, second, first]).find((p) => p.task === 21)?.parent, undefined)
})

test('cycles remain detached and long reverse-ordered chains resolve without recursion', () => {
  const tasks = [first]
  for (let id = 11; id < 4011; id++) {
    tasks.push(
      task(id, {
        ...pin,
        kind: 'activity',
        selected: 'session-' + (id - 1),
        task: id - 1,
        author: 'Tester',
        created: id - 1,
        excerpt: 'Task ' + (id - 1),
      }),
    )
  }
  assert.ok(
    feed(tasks.toReversed())
      .filter((p) => p.work)
      .every((p) => p.parent === root.id),
  )
  const cycle = { ...first, delegation: { ...third.delegation! } }
  assert.deepEqual(
    sessions(feed([cycle, second, third])),
    [10, 11, 12].map((id) => ['session-' + id, undefined]),
  )
})

test('activity cannot impersonate a saved pair or a shadowed assignment', () => {
  const downgraded = { ...first, delegation: { ...pin, kind: 'activity' as const } }
  const shadow = { ...reply, task: first.id, assignment: true }
  for (const saved of [posts, [...posts, shadow]]) {
    assert.equal(feed([downgraded], saved).find((p) => p.work)?.parent, undefined)
  }
  const legacy = { ...reply, id: 'legacy', task: 30, assignment: true }
  const assigned = task(30)
  const saved = [root, legacy]
  const child = next(31, [assigned], legacy.id, saved)
  assert.equal(feed([child, assigned], saved).find((p) => p.task === 31)?.parent, root.id)
  assert.equal(
    feed([child, assigned], [...saved, legacy]).find((p) => p.task === 31)?.parent,
    undefined,
  )
  const conflict = { ...shadow, id: 'session-10' }
  assert.equal(feed(chain, [...posts, conflict]).find((p) => p.task === 11)?.parent, undefined)
})

test('a queued parent keeps its nested thread when launched and resumed', () => {
  const queued: Task = {
    ...first,
    stage: 'Queued',
    source: 'Local',
    job: undefined,
    following: false,
  }
  const dependent = next(15, [queued], 'session-10')
  for (const parent of [queued, first, { ...first, job: 'follow-up', startedAt: 123 }]) {
    const rows = feed([dependent, parent])
    assert.equal(rows.find((row) => row.task === 15)?.parent, root.id)
    assert.equal(sourceState(dependent.delegation!, repo, rows, posts).phase, 'linked')
  }
})
