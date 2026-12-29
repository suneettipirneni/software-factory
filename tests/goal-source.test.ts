import assert from 'node:assert/strict'
import test from 'node:test'
import type { TeamPost } from '../shared/contracts.ts'
import { assertGoalSource, goalSource, type GoalSource } from '../shared/goalSource.ts'

const repo = 'local/app'
const root: TeamPost = {
  repo,
  channel: 'build',
  id: 'r',
  author: 'Taylor',
  body: 'Plan release',
  created: 1,
}
const reply: TeamPost = {
  ...root,
  id: 'a',
  parent: root.id,
  author: 'Builder',
  body: '  Keep this text.\n',
  created: 2,
  task: 42,
}
const next: TeamPost = { ...reply, id: 'b', created: 3, body: 'Run checks' }
const posts = [root, reply, next]
function snapshot({ id, author, body, created }: TeamPost) {
  return { id, author, body, created }
}
const source: GoalSource = {
  channel: root.channel,
  root: root.id,
  selected: next.id,
  messages: [snapshot(next), snapshot(reply)],
}

test('a reply-only subset keeps selection order, whitespace and saved fields despite later replies', () => {
  const parsed = goalSource.safeParse(source)
  assert.ok(parsed.success)
  const typed: GoalSource = parsed.data
  assertGoalSource(typed, repo, [
    ...posts,
    { ...next, id: 'later' },
    { ...reply, repo: 'elsewhere' },
    { ...root, repo: 'elsewhere' },
  ])
  assert.deepEqual(typed, source)
  assert.deepEqual(
    typed.messages.map((m) => m.id),
    ['b', 'a'],
  )
  assertGoalSource({ ...source, selected: root.id, messages: [snapshot(root)] }, repo, posts)
  assertGoalSource({ ...source, messages: [...source.messages, snapshot(root)] }, repo, posts)
})

test('requires unique, non-assignment saved posts in the same project, channel and immediate thread', () => {
  for (const rows of [
    [reply, next],
    [root, next],
    [root, reply],
    [root, reply, { ...next, repo: 'other' }],
    [{ ...root, repo: 'other' }, reply, next],
    [{ ...root, channel: 'other' }, reply, next],
    [root, { ...reply, channel: 'other' }, next],
    [{ ...root, parent: 'elsewhere' }, reply, next],
    [root, reply, { ...next, parent: reply.id }],
    [root, reply, { ...next, parent: undefined }],
    [{ ...root, assignment: true }, reply, next],
    [root, { ...reply, assignment: true }, next],
    [...posts, root],
    [...posts, next],
    [...posts, { ...reply, channel: 'elsewhere', assignment: true }],
  ])
    assert.throws(() => assertGoalSource(source, repo, rows), /Team thread changed/)
  assert.throws(() => assertGoalSource(source, 'other', posts), /Team thread changed/)
})

test('rejects changed saved content and derived messages absent from the journal', () => {
  for (const change of [
    { author: 'Someone else' },
    { created: 2.5 },
    { body: reply.body.trim() },
  ]) {
    assert.throws(
      () => assertGoalSource(source, repo, [root, { ...reply, ...change }, next]),
      /Team thread changed/,
    )
  }
  const derived = { ...snapshot(next), id: 'session-42' }
  assert.throws(
    () => assertGoalSource({ ...source, selected: derived.id, messages: [derived] }, repo, posts),
    /Team thread changed/,
  )
})

test('strict schema rejects invalid source shapes, blank identifiers, missing selection and duplicate IDs', () => {
  const row = snapshot(next)
  for (const invalid of [
    null,
    {},
    { ...source, repo },
    { ...source, root: '\t' },
    { ...source, channel: ' ' },
    { ...source, selected: 'missing' },
    { ...source, messages: [] },
    { ...source, messages: [row, row] },
    { ...source, channel: 'a'.repeat(181) },
    { ...source, root: 'x'.repeat(181) },
    ...[
      { body: ' \n' },
      { created: Infinity },
      { created: NaN },
      { created: '1' },
      { author: 'a'.repeat(121) },
      { task: 42 },
      { parent: root.id },
    ].map((change) => ({ ...source, messages: [{ ...row, ...change }] })),
    ...[' ', 'x'.repeat(181)].map((id) => ({
      ...source,
      selected: id,
      messages: [{ ...row, id }],
    })),
  ])
    assert.equal(goalSource.safeParse(invalid).success, false)
  assert.throws(() => assertGoalSource({ ...source, messages: [] }, repo, posts))
})

test('accepts exactly 12 messages and 8000 UTF-16 body units across the selection', () => {
  const messages = Array.from({ length: 12 }, (_, i) => ({
    ...snapshot(reply),
    id: String(i),
    body: 'x',
  }))
  messages[0].body = '😀'.repeat(3994) + 'x'
  messages[0].author = 'a'.repeat(120)
  const exact: GoalSource = {
    ...source,
    selected: '0',
    root: 'r'.repeat(180),
    channel: 'c'.repeat(180),
    messages,
  }
  assert.deepEqual(goalSource.parse(exact), exact)
  assert.equal(
    goalSource.safeParse({
      ...exact,
      messages: Array.from({ length: 13 }, (_, i) => ({ ...snapshot(next), id: String(i) })),
    }).success,
    false,
  )
  messages[1].body += 'x'
  assert.equal(goalSource.safeParse(exact).success, false)
})
