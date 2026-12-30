import test from 'node:test'
import assert from 'node:assert/strict'
import type { Task } from '../src/tasks/types.ts'
import { continuation, captureContinuation, restoreContinuation } from '../src/team/continuation.ts'
import { pendingFollowUp, resolveFollowUp } from '../src/team/pendingFollowUp.ts'
import { turnRequest } from '../src/team/discussion.ts'
import { checkpoint, restoreTurn, replyPost } from '../src/team/recovery.ts'

const root = {
  repo: 'web',
  channel: 'general',
  created: 10,
  id: 'question',
  author: 'You',
  body: '@Builder Check refunds',
}
const agent = { id: 'build', name: 'Builder', body: '', kind: 'Agents' as const }
const live = {
  attempt: crypto.randomUUID(),
  askedIn: 'general',
  limit: 1,
  turns: 0,
  root,
  speakers: [{ agent, assignments: [] }],
}
const begin = { type: 'begin' as const, key: 'web:general', now: 12, live }
const task: Task = {
  id: 1,
  profileId: agent.id,
  profile: agent.name,
  job: 'first',
  title: 'test',
  repo: root.repo,
  agent: 'Codex',
  source: 'Codex',
  access: 'read-only',
  stage: 'Review',
  branch: 'main',
  seconds: 1,
  outcome: 'completed',
  entries: [{ kind: 'assistant', text: 'Refunds cap at the original payment.' }],
  handoff: {
    channel: root.channel,
    topic: root.body,
    from: 'You',
    discussion: root.id,
    attempt: live.attempt,
    turn: 1,
    limit: 1,
  },
}
const answer = replyPost(live, task)
const question = {
  ...root,
  parent: root.id,
  id: 'follow',
  created: 15,
  body: 'What if it is zero?',
}
function queued() {
  const target = continuation({ phase: 'fresh' }, begin)
  assert.equal(target.phase, 'waiting')
  const route = pendingFollowUp(target, 'web', 'general', [agent], [root])
  assert.equal(route.phase, 'ready')
  const turn = { ...route.plan, root: question, turns: 0, attempt: crypto.randomUUID() }
  const discussion = checkpoint(turn, { phase: 'paused' })
  const restored = restoreTurn({ ...question, discussion: JSON.parse(JSON.stringify(discussion)) })
  assert.ok(restored)
  return restored
}

test('a queued continuation survives restart and binds one exact completed answer', () => {
  const turn = queued()
  assert.equal(turn.after, live.attempt)
  assert.throws(() => turnRequest(turn, []), /verified/)
  const unrelated = { ...question, id: 'later', body: 'unrelated' }
  const rows = [root, answer, question, unrelated]
  const resolved = resolveFollowUp(turn, rows, [task])
  const request = turnRequest(resolved, rows, [task])
  assert.match(request.prompt, /Refunds cap/)
  assert.match(request.prompt, /"replyTarget":true/)
  assert.doesNotMatch(request.prompt, /unrelated/)
  assert.equal(request.access, 'read-only')
  assert.equal(turn.thread?.messages.length, 1)
})
test('ambiguous, changed or missing evidence never falls back to another turn', () => {
  const turn = queued()
  for (const tasks of [
    [],
    [task, task],
    [{ ...task, profileId: 'lead' }],
    [{ ...task, repo: 'elsewhere' }],
    [{ ...task, following: true }],
    [{ ...task, handoff: { ...task.handoff!, attempt: crypto.randomUUID() } }],
  ]) {
    assert.throws(() => resolveFollowUp(turn, [root, answer], tasks), /unavailable/)
  }
  for (const posts of [
    [root],
    [root, answer, answer],
    [root, { ...answer, body: 'changed' }],
    [{ ...root, body: 'Other' }, answer],
    [{ ...root, channel: 'review' }, answer],
  ]) {
    assert.throws(() => resolveFollowUp(turn, posts, [task]), /unavailable/)
  }
})
test('canceling, multi-agent, direct or nested sends cannot capture a fresh draft', () => {
  for (const other of [
    { ...live, canceled: true },
    { ...live, limit: 2 },
    { ...live, askedIn: undefined },
    { ...live, root: question },
  ]) {
    assert.equal(continuation({ phase: 'fresh' }, { ...begin, live: other }).phase, 'fresh')
  }
  const target = continuation({ phase: 'fresh' }, begin)
  assert.equal(target.phase, 'waiting')
  assert.equal(continuation(target, { type: 'clear' }).phase, 'fresh')
  assert.equal(pendingFollowUp(target, 'web', 'general', [], [root]).phase, 'unavailable')
  assert.equal(
    pendingFollowUp(target, 'web', 'general', [agent], [root, root]).phase,
    'unavailable',
  )
})

test('the third question gets both verified exchanges and no unrelated comments', () => {
  const first = queued()
  const second = resolveFollowUp(first, [root, answer, question], [task])
  assert.equal(second.root.quoted?.id, answer.id)
  const secondTask: Task = {
    ...task,
    id: 2,
    job: 'second',
    entries: [{ kind: 'assistant', text: 'Zero payments cannot be refunded.' }],
    handoff: {
      ...task.handoff!,
      discussion: question.id,
      topic: question.body,
      attempt: first.attempt,
    },
  }
  const secondAnswer = replyPost(second, secondTask)
  const unrelated = { ...question, id: 'other', body: 'Private review note' }
  const target = continuation({ phase: 'fresh' }, { ...begin, live: second })
  assert.equal(target.phase, 'waiting')
  const route = pendingFollowUp(
    target,
    'web',
    'general',
    [agent],
    [root, answer, second.root, unrelated],
  )
  assert.equal(route.phase, 'ready')
  const third = { ...question, id: 'third', created: 18, body: 'Why is that?' }
  const queuedThird = { ...route.plan, root: third, turns: 0, attempt: crypto.randomUUID() }
  const saved = checkpoint(queuedThird, { phase: 'paused' })
  const next = restoreTurn({ ...third, discussion: saved })
  assert.ok(next)
  const rows = [root, answer, second.root, unrelated, secondAnswer, third]
  const tasks = [task, secondTask]
  const resolved = resolveFollowUp(next, rows, tasks)
  assert.deepEqual(
    resolved.thread?.messages.map((row) => row.id),
    [root.id, answer.id, question.id, secondAnswer.id],
  )
  assert.equal(resolved.thread?.focus, secondAnswer.id)
  assert.equal(resolved.root.quoted?.id, secondAnswer.id)
  assert.throws(
    () =>
      resolveFollowUp(
        next,
        rows.filter((row) => row !== answer),
        tasks,
      ),
    /unavailable/,
  )
  assert.throws(
    () =>
      resolveFollowUp(
        next,
        rows.map((row) => (row === answer ? { ...row, body: 'edited' } : row)),
        tasks,
      ),
    /unavailable/,
  )
  assert.throws(() => resolveFollowUp(next, rows, [secondTask]), /unavailable/)
})

test('a waiting draft only reconnects to the original completed attempt', () => {
  const draft = {
    id: 'draft',
    repo: 'web',
    channel: 'general',
    updated: 18,
    body: 'Why?',
    continuation: captureContinuation(begin),
  }
  const restore = (current: typeof live | undefined, tasks: Task[]) =>
    restoreContinuation(
      draft,
      current,
      tasks,
      new Map([[answer, root]]),
      new Map([[answer.id, agent.id]]),
    )
  assert.equal(restore(live, []).phase, 'waiting')
  assert.equal(restore(undefined, []).phase, 'unavailable')
  assert.equal(restore(undefined, [task]).phase, 'linked')
  assert.equal(restore(undefined, [task, task]).phase, 'unavailable')
  assert.equal(restore(undefined, [{ ...task, id: 2 }]).phase, 'unavailable')
})
