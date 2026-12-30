import test from 'node:test'
import assert from 'node:assert/strict'
import { channelReplies, goalMessages } from '../src/team/goalMessages.ts'
import { buildFeed, type Update } from '../src/team/feed.ts'
import type { Task } from '../src/tasks/types.ts'
import type { Goal } from '../shared/loops.ts'
import type { TeamUpdate } from '../shared/teamUpdate.ts'

const repo = 'checkout'
const handoff: TeamUpdate = {
  repo,
  author: 'Ada',
  id: 'handoff',
  job: 'next',
  source: 2,
  created: 5,
  kind: 'handoff',
  body: 'I checked the empty cart.',
}
const rootTask = {
  repo,
  source: 'Codex',
  id: 1,
  job: 'start',
  goal: 'goal',
  goalRole: 'Lead',
  goalCycle: 1,
  title: 'Cart',
  outcome: 'completed',
  createdAt: 1,
  entries: [],
} as unknown as Task
const task: Task = {
  ...rootTask,
  id: 2,
  profile: 'Ada',
  job: 'next',
  goalRole: 'Reviewer',
  createdAt: 2,
  entries: [
    { kind: 'status', text: handoff.body, teamUpdate: handoff },
    { kind: 'assistant', text: 'Verified' },
  ],
}
const goal = {
  repo,
  id: 'goal',
  status: 'review',
  cycle: 1,
  checks: ['cart'],
  steps: [
    { id: 1, role: 'Lead', job: 'start', cycle: 1 },
    {
      id: 2,
      role: 'Reviewer',
      agent: 'Ada',
      job: 'next',
      cycle: 1,
      outcome: 'completed',
      summary: 'Verified',
      criteria: [{ state: 'pass', evidence: 'checked' }],
    },
  ],
} as Goal
const rows = buildFeed(repo, [], [rootTask, task], [goal])
const [root, session, note] = rows
test('only the completed assignment folds into its handoff, retaining the review and both journal identities', () => {
  const before = structuredClone(rows)
  const result = goalMessages(repo, rows)
  assert.deepEqual(
    rows.filter((p) => !result.receipts.has(p)),
    [root, note],
  )
  assert.equal(result.sessions.get(note), session)
  assert.equal(session.reviewSummary?.label, 'Cycle 1 · 1/1 checks passed')
  assert.equal(result.sessions.get(note)?.work, task)
  assert.deepEqual(rows, before)
  const live = buildFeed(repo, [], [rootTask, { ...task, following: true }], [goal])
  assert.equal(goalMessages(repo, live).receipts.size, 0)
  assert.equal(goalMessages(repo, rows).receipts.size, 1)
})
test('unmatched, interrupted or ambiguous assignments remain visible', () => {
  const variants: Update[][] = [
    [session, note],
    [root, session],
    [...rows, root],
    [...rows, note],
    [...rows, session],
    [root, { ...session, pinned: true }, note],
    [root, { ...session, parent: 'other' }, note],
    [root, session, { ...note, body: 'stale' }],
    [root, session, { ...note, repo: 'other' }],
    [root, session, { ...note, author: 'Bob' }],
    [root, session, { ...note, channel: 'general' }],
    [...rows, { ...session, id: 'other', work: { ...task, job: 'other' } }],
    [...rows, { ...session, id: 'other', work: { ...task, id: 9 } }],
  ]
  for (const patch of [
    { outcome: 'interrupted' },
    { outcome: 'failed' },
    { goal: 'different' },
    { job: 'changed' },
    { repo: 'other' },
    { side: true },
  ]) {
    variants.push([root, { ...session, work: { ...task, ...patch } as Task }, note])
  }
  for (const kind of ['blocker', 'progress', 'finding'] as const)
    variants.push([
      root,
      session,
      { ...note, reply: { type: 'note', state: 'current', update: { ...handoff, kind } } },
    ])
  for (const state of ['history', 'superseded'] as const)
    variants.push([root, session, { ...note, reply: { type: 'note', state, update: handoff } }])
  for (const items of variants) {
    const projection = goalMessages(repo, items)
    assert.equal(projection.receipts.size, 0)
    assert.equal(projection.sessions.size, 0)
  }
})

test('channel and overview count handoffs once and exclude echoes and internal status', () => {
  const echo = { ...note, id: 'echo' }
  const text = { ...note, id: 'text', author: 'You', reply: undefined }
  const status = { ...text, id: 'system', author: 'Factory' }
  const other = { ...text, id: 'another', parent: 'separate' }
  const replies = channelReplies(
    [...rows, echo, text, status, other],
    goalMessages(repo, rows).receipts,
    new Set([echo]),
  )
  assert.deepEqual(replies.get(root.id), [note, text])
  assert.deepEqual(replies.get('separate'), [other])
})
