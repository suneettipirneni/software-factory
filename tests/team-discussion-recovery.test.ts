import test from 'node:test'
import assert from 'node:assert/strict'
import { teamPost, stateChange } from '../shared/contracts.ts'
import { discussionCheckpoint } from '../shared/discussionCheckpoint.ts'
import { proposePair, transitionDiscussion as step, turnRequest } from '../src/team/discussion.ts'
import {
  checkpoint,
  recoverDiscussion,
  replyPost,
  saveTurn,
  restoreTurn,
} from '../src/team/recovery.ts'
import type { Task } from '../src/tasks/types.ts'

const agents = ['Ada', 'Bert'].map((name) => ({
  id: name,
  name,
  kind: 'Agents' as const,
  repo: 'app',
  body: 'Read carefully',
  effort: 'high' as const,
}))
const plan = proposePair(agents, 'Ada', 'Bert', '2').plan!
const root = {
  id: 'topic',
  repo: 'app',
  channel: 'planning',
  author: 'You',
  body: 'How to ship?',
  created: 1,
}
const turn = { ...plan, root, turns: 0, attempt: crypto.randomUUID() }
const launch = turnRequest(turn, [])
const task: Task = {
  ...launch,
  id: 5,
  job: 'job-a',
  source: 'Codex',
  agent: 'Codex',
  stage: 'Planning',
  branch: 'main',
  seconds: 0,
  entries: [],
  following: true,
}
const topic = teamPost.parse({
  ...root,
  discussion: checkpoint(turn, { phase: 'watching', current: 5, job: 'job-a', canceled: false }),
})
const complete: Task = {
  ...task,
  following: false,
  outcome: 'completed',
  entries: [{ kind: 'assistant', text: 'Test first' }],
}

test('the persisted plan is scoped, bounded and strips unrelated profile metadata', () => {
  const c = topic.discussion!
  assert.ok(c)
  assert.equal(c.speakers[0].agent.effort, 'high')
  assert.ok(stateChange.safeParse({ key: 'team', value: [topic] }).success)
  for (const patch of [
    { limit: 12 },
    { limit: 3 },
    { turns: 2 },
    { turns: 1 },
    { previous: 42 },
    { repo: 'foreign' },
    { speakers: [c.speakers[0], c.speakers[0]] },
  ]) {
    assert.equal(discussionCheckpoint.safeParse({ ...c, ...patch }).success, false)
  }
  for (const patch of [
    { id: 'other' },
    { repo: 'other' },
    { channel: 'other' },
    { parent: 'nested' },
    { author: 'Factory' },
  ]) {
    assert.equal(restoreTurn({ ...topic, ...patch }), undefined)
  }
})
test('recovery only watches an exact job or a unique attempt saved during admission', () => {
  const admitting = {
    ...root,
    discussion: checkpoint(turn, { phase: 'admitting', canceled: false }),
  }
  for (const post of [admitting, topic]) {
    assert.equal(recoverDiscussion([post], [task]).state.phase, 'reattached')
    for (const tasks of [
      [],
      [task, task],
      [{ ...task, repo: 'other' }],
      [{ ...task, profileId: 'different' }],
      [{ ...task, access: 'workspace-write' as const }],
      [{ ...task, handoff: undefined }],
    ]) {
      const recovery = recoverDiscussion([post], tasks)
      assert.equal(recovery.state.phase, 'idle')
      assert.equal(recovery.posts[0].discussion?.status.phase, 'uncertain')
    }
  }
  assert.equal(recoverDiscussion([topic], [{ ...task, job: 'resumed' }]).state.phase, 'idle')
  const canceled = { ...root, discussion: checkpoint(turn, { phase: 'admitting', canceled: true }) }
  assert.equal(recoverDiscussion([canceled], [task]).state.phase, 'interrupt-failed')
})
test('restored replies are posted exactly once with attribution and wait for operator resume', () => {
  const { state } = recoverDiscussion([topic], [complete])
  assert.ok(state.phase === 'reattached')
  const observed = { type: 'observed', turn: state.turn, task: complete } as const
  const paused = step(state, observed)
  assert.ok(paused.phase === 'paused')
  assert.equal(step(paused, observed), paused)
  const reply = replyPost(state.turn, complete)
  assert.equal(reply.author, 'Ada')
  assert.equal(reply.parent, topic.id)
  const c = checkpoint(paused.turn, { phase: 'paused' })
  const rows = saveTurn(saveTurn([topic], paused.turn, c, reply), paused.turn, c, reply)
  assert.equal(rows.length, 2)
  const again = recoverDiscussion(rows, [complete])
  assert.equal(again.state.phase, 'idle')
  const next = restoreTurn(again.posts[0])!
  const resumed = step(again.state, { type: 'resume', turn: next })
  assert.ok(resumed.phase === 'starting')
  assert.equal(step(resumed, { type: 'resume', turn: next }), resumed)
  const request = turnRequest(resumed.turn, rows)
  assert.equal(request.handoff?.from, 'Ada')
  assert.equal(request.handoff?.previous, 5)
  assert.equal(request.profile, 'Bert')
  assert.match(request.prompt, /Test first/)
  assert.equal(request.access, 'read-only')
  const final = { ...complete, id: 6, job: 'job-b', profileId: 'Bert' }
  const running = step(resumed, { type: 'admitted', turn: next, task: final })
  assert.equal(step(running, { type: 'observed', turn: next, task: final }).phase, 'finished')
})

test('a resumed handoff keeps reviewed context and only the directions for its previous attempt', () => {
  const first = { ...turn, history: 'You: Include keyboard navigation' }
  const original = {
    ...root,
    discussion: checkpoint(first, {
      phase: 'watching',
      current: task.id,
      job: task.job!,
      canceled: false,
    }),
  }
  const direction = teamPost.parse({
    ...root,
    parent: root.id,
    id: 'direction',
    body: 'Try shift-tab',
    guideFor: root.id,
    guideRecipient: 'Bert',
    guideAttempt: turn.attempt,
  })
  const rows = [
    original,
    direction,
    { ...direction, id: 'stale', guideAttempt: crypto.randomUUID(), body: 'stale instruction' },
    { ...direction, id: 'foreign', repo: 'foreign', body: 'foreign instruction' },
    { ...direction, id: 'other', guideRecipient: 'Ada', body: 'wrong recipient' },
    { ...root, parent: root.id, id: 'later', body: 'unrelated comment' },
  ]
  const { state } = recoverDiscussion(rows, [complete])
  assert.ok(state.phase === 'reattached')
  const paused = step(state, { type: 'observed', turn: state.turn, task: complete })
  assert.ok(paused.phase === 'paused')
  const posts = saveTurn(
    rows,
    paused.turn,
    checkpoint(paused.turn, { phase: 'paused' }),
    replyPost(state.turn, complete),
  )
  const restored = restoreTurn(posts[0])!
  const request = turnRequest({ ...restored, attempt: crypto.randomUUID() }, posts, [complete])
  assert.match(
    request.prompt,
    /Include keyboard navigation[\s\S]*Ada: Test first[\s\S]*Try shift-tab/,
  )
  assert.doesNotMatch(
    request.prompt,
    /stale instruction|foreign instruction|wrong recipient|unrelated comment/,
  )
  assert.equal(request.prompt.split('Try shift-tab').length, 2)
  assert.equal(
    discussionCheckpoint.safeParse({ ...posts[0].discussion, history: 'x'.repeat(24001) }).success,
    false,
  )
})

test('lost acknowledgements reattach only to the exact request and never revive paused turns', () => {
  const requestId = crypto.randomUUID()
  const lost = { ...root, discussion: checkpoint(turn, { phase: 'uncertain', requestId }) }
  const admitted = { ...task, job: requestId }
  assert.equal(recoverDiscussion([lost], [admitted]).state.phase, 'reattached')
  for (const rows of [
    [task],
    [admitted, { ...admitted, id: 12, repo: 'foreign' }],
    [{ ...admitted, profileId: 'someone else' }],
  ]) {
    assert.equal(recoverDiscussion([lost], rows).state.phase, 'idle')
  }
  for (const phase of ['paused', 'uncertain'] as const) {
    const post = { ...root, discussion: checkpoint(turn, { phase }) }
    assert.equal(recoverDiscussion([post], [admitted]).state.phase, 'idle')
  }
})

test('a lost response cannot displace a newer active job or forget its own receipt', () => {
  const requestId = crypto.randomUUID()
  const other = { ...turn, root: { ...root, id: 'other' }, attempt: crypto.randomUUID() }
  const lost = { ...other.root, discussion: checkpoint(other, { phase: 'uncertain', requestId }) }
  const admitted = { ...task, ...turnRequest(other, []), id: 12, job: requestId }
  const recovery = recoverDiscussion([lost, topic], [admitted, task])
  assert.ok(recovery.state.phase === 'reattached')
  assert.equal(recovery.state.job, task.job)
  assert.equal(recovery.posts[0], lost)
  const resumed = recoverDiscussion([lost], [admitted, task])
  assert.ok(resumed.state.phase === 'reattached')
  assert.equal(resumed.state.job, requestId)
  assert.equal(resumed.posts[0].discussion?.status.phase, 'watching')
})
