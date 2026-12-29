import test from 'node:test'
import assert from 'node:assert/strict'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import { proposeBuilder, decideBuilder } from '../server/codex/builderReview.ts'
import { activeReview, goalThread } from '../src/team/builderMessages.ts'
import {
  buildFeed,
  notices,
  threadOf,
  noticeKey,
  markNotices,
  type Update,
} from '../src/team/feed.ts'
import { attentionQueue } from '../src/team/attention.ts'
import { followedThreads, threadKey } from '../src/team/following.ts'

const lead: Step = {
  role: 'Lead',
  agent: 'Uma',
  cycle: 1,
  id: 17,
  job: 'lead-job',
  started: 3,
  outcome: 'completed',
  summary: 'Complete',
  commands: [],
  failed: 0,
  files: [],
  prompt: 'planning',
}
const start: Goal = {
  id: 'g',
  repo: 'local',
  title: 'Cart checks',
  started: 1,
  status: 'running',
  reviewBuilders: true,
  next: 'Builder',
  steps: [lead],
  write: true,
  budget: 2,
  cycle: 1,
  checks: ['checked'],
  feedback: [],
  instructions: 'Implement',
  note: '',
}
const prior: Task = {
  repo: 'local',
  id: 17,
  profile: 'Uma',
  agent: 'Codex',
  source: 'Codex',
  stage: 'Done',
  outcome: 'completed',
  goal: 'g',
  job: 'lead-job',
  title: 'Plan',
  createdAt: 3,
  branch: 'main',
  seconds: 1,
  entries: [],
}
const rows = (g: Goal, tasks: Task[] = [prior]) => buildFeed('local', [], tasks, [g])
const pending = (posts: Update[]) => posts.filter((p) => p.builder?.phase === 'approval')

test('one scoped decision owns the handoff, independently of read status and a completed Lead', () => {
  const g = proposeBuilder(start, 'Do not publish this prompt')
  const posts = rows(g)
  assert.equal(posts.length, 2)
  assert.equal(posts[0].phase, 'Handed off')
  const [request] = pending(posts)
  assert.match(request.body, /Builder approval · Cart checks/)
  assert.match(request.body, /Uma \(SF-17\) → Builder · Workspace write/)
  assert.equal(request.created, g.proposal?.created)
  assert.ok(!request.body.includes('Do not publish'))
  assert.deepEqual(threadOf(request), { channel: 'goals', parent: 'lead-job' })
  assert.deepEqual(notices(posts), [request])
  const read = markNotices([], notices(posts))
  assert.equal(read.includes(noticeKey(request)), true)
  assert.equal(activeReview(request, g), g)
  const actions = attentionQueue(g.repo, posts, [prior], [g])
  assert.deepEqual(
    actions.map((a) => a.kind),
    ['Decision'],
  )
  assert.equal(actions[0].post, request)
  const followed = followedThreads(
    g.repo,
    posts,
    new Set([threadKey('goals', 'lead-job')]),
    notices(posts),
  )
  assert.equal(followed.get(threadKey('goals', 'lead-job'))?.state, 'unread')
  const withoutTask = rows(g, [])
  assert.equal(withoutTask[0].id, 'lead-job')
  assert.equal(pending(withoutTask)[0].id, request.id)
})

test('first Builder gets a permanent thread before admission and keeps it after approval', () => {
  const pendingGoal = proposeBuilder({ ...start, steps: [], write: false }, 'read')
  const g = { ...pendingGoal, proposal: { ...pendingGoal.proposal!, agent: 'Sage' } }
  const initial = rows(g, [])
  assert.equal(initial.length, 2)
  const [request] = pending(initial)
  assert.equal(initial[0].builder?.phase, 'thread')
  assert.equal(request.parent, initial[0].id)
  assert.match(request.body, /You → Sage · Read only/)
  assert.equal(attentionQueue('local', initial, [], [g]).length, 1)
  const approved = decideBuilder(g, g.proposal!, { action: 'approved', job: 'builder-job' })
  const step = {
    ...lead,
    agent: 'Sage',
    role: 'Builder' as const,
    job: 'builder-job',
    id: 18,
    started: Date.now(),
    outcome: undefined,
    summary: undefined,
  }
  const running = { ...approved, steps: [step] }
  const task: Task = {
    ...prior,
    id: 18,
    job: 'builder-job',
    stage: 'Building',
    following: true,
    outcome: 'running',
    createdAt: step.started,
  }
  const posts = rows(running, [task])
  assert.equal(goalThread(running), initial[0].id)
  assert.equal(posts.find((p) => p.work)?.parent, initial[0].id)
  const receipt = posts.find((p) => p.builder?.phase === 'approved')!
  assert.equal(receipt.id, request.id)
  assert.match(receipt.body, /You → Sage · SF-18/)
  assert.equal(activeReview(request, running), undefined)
  assert.deepEqual(attentionQueue('local', posts, [task], [running]), [])
  assert.equal(pending(posts).length, 0)
})

test('successive revisions replace only the pending action and rejection leaves history without a ghost blocker', () => {
  let g = proposeBuilder(start, 'original')
  const old = pending(rows(g))[0]
  for (const guidance of ['private change one', 'private change two']) {
    const revised = decideBuilder(g, g.proposal!, { action: 'revised', guidance })
    g = proposeBuilder({ ...revised, status: 'running' }, 'new')
  }
  const posts = rows(g)
  assert.equal(posts.filter((p) => p.builder?.phase === 'revised').length, 2)
  assert.equal(pending(posts).length, 1)
  assert.equal(notices(posts).length, 1)
  assert.notEqual(noticeKey(old), noticeKey(pending(posts)[0]))
  assert.ok(posts.every((p) => !p.body.includes('private change')))
  assert.equal(activeReview(old, g), undefined)
  assert.deepEqual(attentionQueue('local', [old], [prior], [g]), [])
  const rejected = decideBuilder(g, g.proposal!, { action: 'rejected' })
  const replay = JSON.parse(JSON.stringify(rejected)) as Goal
  replay.decisions!.push(replay.decisions![0])
  const ended = rows(replay)
  assert.equal(ended.filter((p) => p.builder).length, 3)
  assert.equal(ended.filter((p) => p.builder?.phase === 'rejected').length, 1)
  assert.ok(ended.every((p) => p.phase !== 'Blocked'))
  assert.deepEqual(attentionQueue('local', ended, [prior], [replay]), [])
})

test('foreign projects, reused proposal IDs, in-flight steps and stale slots cannot open controls', () => {
  const g = proposeBuilder(start, 'private')
  const [request] = pending(rows(g))
  for (const invalid of [
    { ...g, repo: 'other' },
    { ...g, slot: 1 },
    { ...g, cycle: 2 },
    { ...g, steps: [{ ...lead, summary: undefined, outcome: undefined }] },
    { ...g, reviewBuilders: false },
    {
      ...g,
      decisions: [
        {
          proposal: g.proposal!.id,
          cycle: 1,
          slot: 0,
          at: 9,
          agent: 'Builder',
          action: 'approved' as const,
        },
      ],
    },
  ]) {
    assert.equal(activeReview(request, invalid), undefined)
    assert.equal(pending(rows(invalid, [])).length, 0)
    assert.deepEqual(attentionQueue('local', [request], [], [invalid]), [])
  }
  assert.deepEqual(buildFeed('elsewhere', [], [prior], [g]), [])
  assert.equal(activeReview({ ...request, parent: 'wrong' }, g), undefined)
})
