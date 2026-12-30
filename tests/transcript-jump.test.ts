import test from 'node:test'
import assert from 'node:assert/strict'
import type { Task } from '../src/tasks/types.ts'
import { latestWindow, moveWindow } from '../src/transcript/messageWindow.ts'
import { locateReply } from '../src/team/transcriptJump.ts'
import { buildFeed } from '../src/team/feed.ts'
import { sessionPrompt } from '../shared/sessionResult.ts'

const text = 'Identical text'
const teamUpdate = {
  id: 'note',
  author: 'Lee',
  job: 'run',
  kind: 'finding' as const,
  source: 1,
  repo: 'cart',
  body: text,
  created: 2,
}
const task: Task = {
  id: 1,
  title: 'Check checkout',
  repo: 'cart',
  source: 'Codex',
  agent: 'Codex',
  branch: 'main',
  stage: 'Review',
  outcome: 'completed',
  seconds: 0,
  createdAt: 1,
  profile: 'Lee',
  job: 'run',
  base: 1,
  entries: [
    sessionPrompt(text),
    { kind: 'assistant', text },
    { kind: 'status', text, teamUpdate },
    { kind: 'user', steeringId: 'steer', text, time: new Date(3).toISOString() },
  ],
}
test('Team jumps are scoped to a journal entry, even when every line matches', () => {
  const [, note, steer] = buildFeed(task.repo, [], [task], [])
  for (const [post, index] of [
    [note, 2],
    [steer, 3],
  ] as const) {
    const jump = { job: task.job, post }
    assert.deepEqual(locateReply(task, jump), { phase: 'found', index })
    for (const patch of [
      { repo: 'other' },
      { job: 'new' },
      { id: 2 },
      { side: true },
      { entries: task.entries.slice(0, 2) },
      { entries: [...task.entries, task.entries[index]] },
    ])
      assert.equal(locateReply({ ...task, ...patch }, jump).phase, 'missing')
    assert.equal(
      locateReply(task, { ...jump, post: { ...post, body: 'changed' } }).phase,
      'missing',
    )
  }
})
test('two equal answers in a resumed session navigate independently', () => {
  const first = { ...task, entries: [sessionPrompt('First'), { kind: 'assistant' as const, text }] }
  const resumed = {
    ...first,
    job: 'second',
    base: 3,
    entries: [...first.entries, sessionPrompt('Next', first), { kind: 'assistant' as const, text }],
  }
  const [, older, newer] = buildFeed(task.repo, [], [resumed], [])
  assert.deepEqual(locateReply(resumed, { job: 'second', post: older }), {
    phase: 'found',
    index: 1,
  })
  assert.deepEqual(locateReply(resumed, { job: 'second', post: newer }), {
    phase: 'found',
    index: 3,
  })
  assert.equal(locateReply(resumed, { job: 'run', post: older }).phase, 'missing')
})
test('an older destination opens a bounded window and paging returns to live updates', () => {
  const latest = latestWindow(1000)
  for (const index of [-1, 0.5, 1000, NaN])
    assert.equal(moveWindow(latest, 1000, { type: 'jump', index }), latest)
  const first = moveWindow(latest, 1000, { type: 'jump', index: 2 })
  assert.deepEqual(first, { phase: 'history', start: 0, end: 80 })
  assert.equal(moveWindow(first, 1001, { type: 'older' }), first)
  assert.deepEqual(moveWindow(first, 1001, { type: 'latest' }), latestWindow(1001))
  const past = moveWindow(first, 1001, { type: 'jump', index: 900 })
  assert.deepEqual(past, { phase: 'history', start: 895, end: 975 })
  assert.deepEqual(moveWindow(past, 1001, { type: 'newer' }), { phase: 'live', start: 895 })
  assert.deepEqual(moveWindow(first, 1001, { type: 'jump', index: 1000 }), latestWindow(1001))
})

test('a discussion opens its own final answer only while author, channel and job match', () => {
  const direct: Task = {
    ...task,
    access: 'read-only',
    handoff: {
      discussion: 'root',
      channel: '@build',
      from: 'You',
      turn: 1,
      limit: 1,
      topic: 'Question',
    },
    entries: [sessionPrompt('Question'), { kind: 'assistant', text }, { kind: 'assistant', text }],
  }
  const post = {
    id: 'discussion-root-run',
    parent: 'root',
    repo: 'cart',
    channel: '@build',
    author: 'Lee',
    task: 1,
    body: text,
    created: 1,
  }
  const jump = { job: 'run', post }
  assert.deepEqual(locateReply(direct, jump), { phase: 'found', index: 2 })
  for (const patch of [
    { channel: 'general' },
    { author: 'Other' },
    { id: 'discussion-root-other' },
    { body: 'changed' },
  ]) {
    assert.equal(locateReply(direct, { ...jump, post: { ...post, ...patch } }).phase, 'missing')
  }
  for (const patch of [
    { following: true },
    { access: 'workspace-write' as const },
    { base: 3 },
    { entries: [] },
  ]) {
    assert.equal(locateReply({ ...direct, ...patch }, jump).phase, 'missing')
  }
})
