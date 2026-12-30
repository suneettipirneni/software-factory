import assert from 'node:assert/strict'
import test from 'node:test'
import { attentionQueue, filterQueue } from '../src/team/attention.ts'
import { buildFeed, markNotices, noticeKey, notices, threadOf } from '../src/team/feed.ts'
import type { Goal } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import type { FrictionItem } from '../src/workspace/useNotices.ts'
import type { TeamPost } from '../shared/contracts.ts'

const repo = 'app'
const base: Task = {
  repo,
  id: 4,
  title: 'Check release',
  agent: 'Codex',
  source: 'Codex',
  stage: 'Review',
  job: 'v1',
  branch: 'main',
  entries: [],
  seconds: 1,
  profile: 'Lee',
  outcome: 'completed',
}
const failure: Task = { ...base, id: 6, job: 'v2', outcome: 'failed', failureNote: 'Check runtime' }
const issue: FrictionItem = {
  id: 'agent-1',
  repo,
  source: 4,
  done: false,
  body: 'Missing cache',
  priority: 'Urgent',
  notice: {
    repo,
    source: 4,
    created: 2,
    job: 'v1',
    reporter: 'Lee',
    priority: 'Normal',
    summary: 'Missing cache',
    suggestion: 'Cache results',
    evidence: 'Miss',
  },
}
const topic: TeamPost = {
  repo,
  channel: 'ops',
  author: 'You',
  id: 'topic',
  created: 1,
  body: 'Release readiness',
}
function queue(
  tasks: Task[],
  goals: Goal[] = [],
  issues: FrictionItem[] = [],
  posts: TeamPost[] = [],
) {
  const rows = buildFeed(repo, posts, tasks, goals, issues)
  return attentionQueue(repo, rows, tasks, goals)
}
test('marking all read preserves unresolved work, search, priority and original thread', () => {
  const assigned = { ...topic, id: 'assignment', parent: topic.id, task: 4, assignment: true }
  const tasks = [base, failure, { ...failure, id: 12, repo: 'other' }]
  const rows = buildFeed(repo, [topic, assigned], tasks, [], [issue])
  const receipts = markNotices([], notices(rows))
  assert.ok(notices(rows).every((row) => receipts.includes(noticeKey(row))))
  const actions = attentionQueue(repo, rows, tasks, [])
  assert.deepEqual(
    actions.map((a) => a.kind),
    ['Friction', 'Failure', 'Decision'],
  )
  assert.deepEqual(
    actions.map((a) => a.priority),
    ['Urgent', 'High', 'Normal'],
  )
  assert.deepEqual(threadOf(actions[2].post), { channel: 'ops', parent: 'topic' })
  const items = actions.map((action) => ({ post: action.post, action }))
  assert.deepEqual(filterQueue(items, '#ops SF-4 lee', 'Decision'), [items[2]])
  assert.deepEqual(filterQueue(items, 'runtime high', 'All types'), [items[1]])
  assert.deepEqual(filterQueue(items, 'cache', 'Failure'), [])
  assert.equal(attentionQueue('other', rows, tasks, []).length, 0)
})
test('approval, reruns, superseded failures and closed sessions release attention', () => {
  assert.equal(
    queue([
      { ...base, decision: 'Approved' },
      { ...failure, stage: 'Done' },
    ]).length,
    0,
  )
  assert.equal(queue([{ ...failure, following: true }]).length, 0)
  assert.equal(
    queue([failure, { ...base, replaces: failure.id, stage: 'Queued', source: 'Local' }]).length,
    0,
  )
  assert.equal(queue([failure, { ...base, replaces: failure.id, repo: 'other' }]).length, 1)
  assert.match(queue([{ ...base, decision: 'Changes requested' }])[0].reason, /requested changes/)
  assert.match(
    queue([
      { ...base, comments: [{ path: 'file', id: '1', body: 'check', index: 0, resolved: false }] },
    ])[0].reason,
    /1 open review/,
  )
  assert.match(
    queue([{ ...base, acceptance: [{ text: 'test', done: false }] }])[0].reason,
    /1 remaining check/,
  )
})
test('pipeline ownership moves to the exact latest job and ignores stale, pending and stopped steps', () => {
  const first = { ...base, goal: 'g' }
  const current = { ...failure, goal: 'g' }
  const goal = {
    repo,
    id: 'g',
    status: 'blocked',
    note: 'Missing tests',
    steps: [
      { id: 4, job: 'v1', outcome: 'completed' },
      { id: 6, job: 'v2', outcome: 'failed' },
    ],
  } as Goal
  const tasks = [first, current]
  const actions = queue(tasks, [goal])
  assert.equal(actions.length, 1)
  assert.equal(actions[0].kind, 'Blocker')
  assert.match(actions[0].reason, /Missing tests/)
  assert.deepEqual(threadOf(actions[0].post), { channel: 'goals', parent: 'v1' })
  assert.equal(queue([first, { ...current, job: 'replaced' }], [goal]).length, 0)
  assert.equal(queue(tasks, [{ ...goal, status: 'stopped' }]).length, 0)
  assert.equal(queue(tasks, [{ ...goal, status: 'running' }]).length, 0)
  assert.equal(
    queue(tasks, [{ ...goal, steps: goal.steps.map((s) => ({ ...s, outcome: undefined })) }])
      .length,
    0,
  )
  assert.equal(queue(tasks, [{ ...goal, status: 'paused' }])[0].kind, 'Decision')
  const repeated: Goal = {
    ...goal,
    status: 'paused',
    cycle: 2,
    budget: 3,
    stall: { job: 'v2', evidence: 'private' },
    steps: [goal.steps[0], { ...goal.steps[1], role: 'Reviewer', cycle: 2, outcome: 'completed' }],
  }
  const [action] = queue(tasks, [repeated])
  assert.equal(action.kind, 'Blocker')
  assert.equal(action.reason, 'Repeated failure · Guide cycle 3 of 3 in the thread')
  assert.equal(queue(tasks, [{ ...repeated, budget: 2 }])[0].kind, 'Decision')
  assert.equal(queue(tasks, [{ ...goal, status: 'review' }])[0].kind, 'Decision')
  assert.equal(queue(tasks, [{ ...goal, repo: 'other' }]).length, 0)
})
test('delivery dependencies disappear from attention only once verified or unlinked', () => {
  const dependent: Task = {
    ...base,
    id: 77,
    stage: 'Queued',
    source: 'Local',
    requires: [4],
    report: 'batch',
  }
  const approved: Task = {
    ...base,
    report: 'batch',
    stage: 'Done',
    decision: 'Approved',
    evidence: 'ok',
    acceptance: [{ text: 'verified', done: true }],
  }
  assert.match(queue([dependent])[0].reason, /SF-4/)
  assert.equal(queue([dependent, approved]).length, 0)
  assert.equal(queue([dependent, { ...approved, repo: 'foreign' }])[0].kind, 'Blocker')
  assert.equal(queue([dependent, { ...approved, evidence: undefined }])[0].kind, 'Blocker')
  assert.equal(queue([{ ...dependent, requires: [] }]).length, 0)
})
test('open findings return for verification after delegated work and disappear on resolution', () => {
  const fix: Task = { ...base, id: 9, parent: 4, source: 'Local', stage: 'Queued' }
  const finding = { ...issue, fix: fix.id }
  assert.equal(queue([fix], [], [finding]).length, 0)
  assert.equal(queue([{ ...fix, stage: 'Building', following: true }], [], [finding]).length, 0)
  assert.match(queue([{ ...fix, stage: 'Done' }], [], [finding])[0].reason, /Verify the fix/)
  assert.match(queue([], [], [finding])[0].reason, /missing follow-up/)
  assert.equal(queue([], [], [{ ...finding, done: true }]).length, 0)
})
test('stale render and snoozed reviews cannot claim attention', () => {
  const later = { ...base, snooze: 500 }
  const rows = buildFeed(repo, [], [later], [])
  assert.equal(attentionQueue(repo, rows, [later], [], 499).length, 0)
  assert.equal(attentionQueue(repo, rows, [later], [], 500).length, 1)
  assert.equal(attentionQueue(repo, rows, [{ ...later, decision: 'Approved' }], [], 600).length, 0)
})

test('verification gaps belong only to the current completed work session', () => {
  const task: Task = {
    ...base,
    entries: [{ kind: 'status', text: 'Incomplete', verificationGap: 'failed' }],
  }
  assert.equal(queue([task])[0]?.reason, 'Verification needed')
  for (const patch of [
    { base: 1 },
    { source: 'Demo' },
    { following: true },
    { outcome: 'failed' },
    { decision: 'Approved' },
    { entries: [...task.entries, { kind: 'assistant', text: 'Done' }] },
  ] as Partial<Task>[]) {
    assert.notEqual(queue([{ ...task, ...patch }])[0]?.reason, 'Verification needed')
  }
})
