import assert from 'node:assert/strict'
import test from 'node:test'
import { teamPost, type TeamPost } from '../shared/contracts.ts'
import { discussionCheckpoint } from '../shared/discussionCheckpoint.ts'
import type { Task } from '../src/tasks/types.ts'
import { channelAsk } from '../src/team/channelAsk.ts'
import {
  proposePair,
  proposeTeam,
  speaker,
  transitionDiscussion as step,
  turnRequest,
  type DiscussionTurn,
} from '../src/team/discussion.ts'
import { discussionLinks } from '../src/team/discussionQuotes.ts'
import { goalOffer } from '../src/team/goalRequest.ts'
import { checkpoint, recoverDiscussion, replyPost, restoreTurn } from '../src/team/recovery.ts'

const agents = ['Lee', 'Jo'].map((name) => ({
  id: name,
  name,
  kind: 'Agents' as const,
  body: 'Check local files',
  effort: 'high' as const,
}))
const root: TeamPost = {
  id: 'topic',
  repo: 'app',
  channel: 'general',
  author: 'You',
  body: '@Lee @Jo Can we fix checkout?',
  created: 1,
}
function start(): DiscussionTurn {
  const ask = channelAsk(root.repo, root.channel, root.body, agents, true, false)
  assert.equal(ask.phase, 'ready')
  const next = step({ phase: 'idle' }, { type: 'start', plan: ask.plan, root })
  assert.equal(next.phase, 'starting')
  assert.equal(next.turn.limit, null)
  return next.turn
}

function answer(input: DiscussionTurn, text: string, posts = [root], tasks: Task[] = []) {
  const turn = { ...input, attempt: crypto.randomUUID() }
  const launch = turnRequest(turn, posts, tasks)
  const task: Task = {
    ...launch,
    id: turn.turns + 1,
    job: crypto.randomUUID(),
    agent: 'Codex',
    source: 'Codex',
    stage: 'Planning',
    seconds: 1,
    branch: 'main',
    outcome: 'completed',
    following: false,
    entries: [
      { kind: 'user', text: launch.prompt },
      { kind: 'assistant', text },
    ],
  }
  const state = step({ phase: 'starting', turn }, { type: 'admitted', task, turn })
  assert.equal(state.phase, 'running')
  const observe = (completed: Task = task) =>
    step(state, { type: 'observed', turn, task: completed })
  return { turn, task, state, observe }
}

test('adaptive exchanges continue while speakers resolve new issues, then expose only the verified offer', () => {
  const posts = [root]
  const tasks: Task[] = []
  let current = start()
  assert.equal(proposePair(agents, 'Lee', 'Jo', 'Automatic').plan?.limit, null)
  assert.equal(
    proposeTeam(
      {
        id: 'checkout',
        name: 'Checkout',
        steps: [
          { agent: 'Lee', role: 'Lead', brief: 'Plan' },
          { agent: 'Jo', role: 'Tester', brief: 'Test' },
        ],
      },
      agents,
    ).plan?.limit,
    null,
  )
  for (let i = 0; i < 14; i++) {
    const peer = speaker(current, 1).agent.name
    const { turn, task, observe } = answer(
      current,
      'I reproduced cart case ' + i + '.\n@' + peer + ', can you check case ' + i + '?',
      posts,
      tasks,
    )
    const next = observe()
    assert.equal(next.phase, 'starting')
    posts.push(teamPost.parse(replyPost(turn, task)))
    tasks.push(task)
    current = next.turn
  }
  const { turn, task, observe } = answer(
    current,
    'The discount is applied twice.\nWant me to fix duplicate discounts?',
    posts,
    tasks,
  )
  const discussion = checkpoint(turn, {
    phase: 'watching',
    current: task.id,
    job: task.job!,
    canceled: false,
  })
  assert.equal(restoreTurn({ ...root, discussion })?.turns, 14)
  for (const patch of [
    { limit: undefined },
    { limit: 6 },
    { speakers: discussion.speakers.slice(0, 1) },
    { previous: undefined },
    { turns: -1 },
  ])
    assert.equal(discussionCheckpoint.safeParse({ ...discussion, ...patch }).success, false)
  const end = observe()
  assert.equal(end.phase, 'finished')
  assert.equal(end.reason, undefined)
  const reply = teamPost.parse(replyPost(turn, task, true))
  tasks.push(task)
  const rows = [...posts, reply]
  const { finalReplies } = discussionLinks(root.repo, rows, tasks)
  assert.equal(finalReplies.size, 1)
  assert.equal(goalOffer(rows, finalReplies)?.answer, reply)
  assert.equal(
    discussionLinks(root.repo, [...posts, { ...reply, discussionEnd: crypto.randomUUID() }], tasks)
      .finalReplies.size,
    0,
  )
})

test('no extra turns for duplicate questions, reused findings, missing evidence or unattributed requests', () => {
  const first = answer(start(), 'The cart clamps to zero.\n@Jo, is checkout capped?')
  const next = first.observe()
  assert.equal(next.phase, 'starting')
  const posts = [root, replyPost(first.turn, first.task)]
  for (const [text, reason] of [
    ['The cart has a new total.\n@Lee, Is checkout CAPPED?', 'stalled'],
    ['The cart clamps to zero.\n@Lee, do refunds work?', 'stalled'],
    ['@Lee, can you check this?', 'stalled'],
    ['We can ship. Is that enough?', undefined],
    ['A quote from the issue.\n> @Lee, can you check this?', undefined],
    ['I found a detail.\n@Someone, should we change it?', undefined],
  ] as const) {
    const end = answer(next.turn, text, posts, [first.task]).observe()
    assert.equal(end.phase, 'finished')
    assert.equal(end.reason, reason)
  }
  assert.throws(
    () => answer(next.turn, 'Thanks', [root, { ...posts[1], body: 'Edited' }], [first.task]),
    /previous answer changed/,
  )
  assert.throws(
    () => answer(next.turn, 'Thanks', posts, [{ ...first.task, job: crypto.randomUUID() }]),
    /previous answer changed/,
  )
})

test('a live request to guide the next speaker overrides natural closure only for the exact turn', () => {
  const first = answer(start(), 'The cart clamps to zero.')
  const next = first.observe()
  assert.equal(next.phase, 'starting')
  const posts = [root, replyPost(first.turn, first.task)]
  const { state, turn, task, observe } = answer(next.turn, 'That matches checkout.', posts, [
    first.task,
  ])
  assert.equal(observe().phase, 'finished')
  const event = { type: 'observed' as const, turn, task }
  assert.equal(step(state, { ...event, guided: first.turn }).phase, 'finished')
  assert.equal(step(state, { ...event, guided: turn }).phase, 'starting')
  const canceled = step(state, { type: 'cancel', root })
  assert.equal(step(canceled, { ...event, guided: turn }).phase, 'stopped')
})

test('a genuine blocker ends an exchange early, stale progress cannot block it', () => {
  const { task, observe } = answer(start(), 'Which policy applies?')
  const note = {
    id: crypto.randomUUID(),
    job: task.job!,
    source: task.id,
    repo: root.repo,
    author: 'Lee',
    created: Date.now(),
    kind: 'blocker' as const,
    body: 'Missing policy',
  }
  function withNote(job: string) {
    return observe({
      ...task,
      entries: [...task.entries, { kind: 'status', text: note.body, teamUpdate: { ...note, job } }],
    })
  }
  const blocked = withNote(note.job)
  assert.equal(blocked.phase, 'finished')
  assert.equal(blocked.reason, 'blocked')
  assert.equal(withNote(crypto.randomUUID()).phase, 'starting')
  for (const limit of [null, 4]) {
    const end = answer(
      { ...start(), limit, askedIn: undefined },
      "I'm blocked on a decision. Which policy applies?",
    ).observe()
    assert.equal(end.phase, 'finished')
    assert.equal(end.reason, 'blocked')
  }
})

test('cancellation, replaced jobs and reattachment do not silently authorize another speaker', () => {
  const { turn, task, state, observe } = answer(start(), 'I found the issue.')
  const stopped = step(state, { type: 'cancel', root })
  assert.equal(step(stopped, { type: 'observed', turn, task }).phase, 'stopped')
  assert.equal(observe({ ...task, job: crypto.randomUUID() }).phase, 'stopped')
  for (const patch of [
    { attempt: crypto.randomUUID() },
    { limit: 2 },
    { turn: 2 },
    { topic: 'edited' },
    { from: 'Jo' },
  ])
    assert.equal(observe({ ...task, handoff: { ...task.handoff!, ...patch } }).phase, 'stopped')
  const discussion = checkpoint(turn, {
    phase: 'watching',
    current: task.id,
    job: task.job!,
    canceled: false,
  })
  const restored = recoverDiscussion([{ ...root, discussion }], [task]).state
  assert.equal(restored.phase, 'reattached')
  const paused = step(restored, { type: 'observed', turn: restored.turn, task })
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.turn.turns, 1)
  assert.equal(step(paused, { type: 'resume', turn: { ...paused.turn, turns: -1 } }), paused)
  assert.equal(step(paused, { type: 'resume', turn: paused.turn }).phase, 'starting')
})
