import assert from 'node:assert/strict'
import test from 'node:test'
import type { RecordItem, TeamPost } from '../shared/contracts.ts'
import { channelReply, goalReply, replyQueue } from '../src/team/channelReply.ts'
import { threadContext, quoteReply, selection } from '../src/team/threadAsk.ts'
import { updateDrafts } from '../src/team/drafts.ts'

const agents: RecordItem[] = ['lead', 'build', 'review'].map((id) => ({
  id,
  name: id + ' profile',
  kind: 'Agents',
  body: 'read',
}))
const root: TeamPost = {
  repo: 'web',
  channel: 'general',
  body: 'Root',
  id: 'one',
  author: 'You',
  created: 1,
}
const question = { ...root, id: 'two', parent: 'one', body: 'Old question' }
const answer = { ...question, id: 'three', author: 'build profile', body: 'Old answer' }
const rows = [
  root,
  question,
  answer,
  ...Array.from({ length: 10 }, (_, i) => ({ ...question, id: 'later' + i, body: 'Other topic' })),
]

test('routes public sends to a single project profile, never a private channel or ambiguous identity', () => {
  for (const [channel, id] of [
    ['general', 'lead'],
    ['review', 'review'],
    ['engineering', 'build'],
    ['docs', 'lead'],
  ]) {
    const reply = channelReply('web', channel, agents)
    assert.equal(reply.phase, 'ready')
    assert.equal(reply.plan.limit, 1)
    assert.equal(reply.plan.speakers[0].agent.id, id)
    assert.equal(reply.plan.askedIn, channel)
  }
  assert.equal(channelReply('web', 'general', [...agents, agents[0]]).phase, 'unavailable')
  assert.equal(
    channelReply('web', 'general', [{ ...agents[0], repo: 'other' }]).phase,
    'unavailable',
  )
  assert.equal(channelReply('web', '@lead', agents).phase, 'local')
})

test('an older quoted answer brings its question, excluding newer siblings and rejecting stale quotes', () => {
  const quote = quoteReply(answer)
  const context = threadContext('web', 'general', 'one', rows, quote, new Map([[answer, question]]))
  assert.equal(context.phase, 'ready')
  const { brief } = context
  assert.deepEqual(
    brief.messages.map((m) => m.id),
    ['one', 'two', 'three'],
  )
  const chosen = selection({ phase: 'automatic' }, { type: 'preview', brief })
  assert.equal(selection(chosen, { type: 'toggle', brief, id: quote.id }), chosen)
  const reply = channelReply('web', 'general', agents, context)
  assert.equal(reply.phase, 'ready')
  assert.equal(reply.name, answer.author)
  assert.equal(channelReply('web', 'other', agents, context).phase, 'unavailable')
  for (const patch of [{ created: 9 }, { body: 'Changed' }, { author: 'Someone else' }]) {
    assert.equal(
      threadContext('web', 'general', 'one', rows, { ...quote, ...patch }).phase,
      'unavailable',
    )
  }
  const target = { repo: 'web', channel: 'general', parent: 'one' }
  const draft = updateDrafts([], { type: 'edit', body: 'Follow up', target, quoted: quote }, 12)
  assert.equal(draft.phase, 'changed')
  const next = updateDrafts(draft.rows, { type: 'edit', target, body: 'Edited' }, 13)
  assert.equal(next.phase, 'changed')
  assert.deepEqual(next.rows[0].quoted, quote)
  const moved = updateDrafts(next.rows, { type: 'move', draft: next.rows[0] }, 14)
  assert.equal(moved.phase, 'changed')
  assert.equal(moved.rows[0].quoted, undefined)
})

test('a queued reply can be consumed once in order, canceled independently or paused on interruption', () => {
  const a = { ...root, attempt: 'a' }
  const b = { ...question, attempt: 'b' }
  const queue = replyQueue([a], { type: 'enqueue', request: b })
  assert.equal(replyQueue(queue, { type: 'enqueue', request: { ...b } }), queue)
  assert.equal(replyQueue(queue, { type: 'take', request: b }), queue)
  assert.equal(replyQueue(queue, { type: 'cancel', request: { ...a } }), queue)
  assert.deepEqual(replyQueue(queue, { type: 'cancel', request: b }), [a])
  const rest = replyQueue(queue, { type: 'take', request: a })
  assert.deepEqual(rest, [b])
  assert.equal(replyQueue(rest, { type: 'take', request: a }), rest)
  assert.deepEqual(replyQueue(queue, { type: 'pause' }), [])
})

test('a saved answer follows its verified profile through renames and never falls back to another speaker', () => {
  const saved = { ...answer, id: 'discussion-one-job' }
  const profiles = [agents[0], { ...agents[1], name: 'Ada' }, { ...agents[2], name: answer.author }]
  const recipients = new Map([[saved.id, 'build']])
  for (const focus of [undefined, quoteReply(saved)]) {
    const context = threadContext('web', 'general', root.id, [root, saved], focus)
    assert.equal(context.phase, 'ready')
    const send = (agents: RecordItem[], ids = recipients) =>
      channelReply('web', 'general', agents, context, ids)
    const result = send(profiles)
    assert.equal(result.phase, 'ready')
    assert.equal(result.name, 'Ada')
    assert.equal(result.plan.speakers[0].agent.id, 'build')
    assert.equal(send(profiles, new Map()).phase, 'unavailable')
    assert.equal(send([profiles[0], profiles[2]]).phase, 'unavailable')
    assert.equal(send([...profiles, profiles[1]]).phase, 'unavailable')
    assert.equal(
      send([profiles[0], profiles[2], { ...profiles[1], repo: 'other' }]).phase,
      'unavailable',
    )
  }
})

test('only a verified quote routes a read-only question in its original goal thread', () => {
  const parent = { ...root, channel: 'goals' }
  const note = { ...answer, channel: 'goals', id: 'team-update-1', author: 'Old name' }
  const context = threadContext('web', 'goals', parent.id, [parent, note], quoteReply(note))
  assert.equal(context.phase, 'ready')
  const recipients = new Map([[note.id, 'build']])
  const route = goalReply('web', parent.id, note.id, agents, context, recipients, 'ready')
  assert.equal(route?.phase, 'ready')
  assert.equal(route.name, 'build profile')
  assert.equal(route.plan.limit, 1)
  assert.equal(route.plan.thread?.focus, note.id)
  assert.equal(route.plan.thread?.parent, parent.id)
  for (const state of ['busy', 'offline', 'missing'] as const)
    assert.equal(
      goalReply('web', parent.id, note.id, agents, context, recipients, state)?.phase,
      'unavailable',
    )
  for (const [repo, id, target] of [
    ['other', parent.id, note.id],
    ['web', 'stale', note.id],
    ['web', parent.id, 'discussion-wrong'],
  ])
    assert.equal(
      goalReply(repo, id, target, agents, context, recipients, 'ready')?.phase,
      'unavailable',
    )
  assert.equal(
    goalReply('web', parent.id, 'manual', agents, context, recipients, 'ready'),
    undefined,
  )
  assert.equal(
    goalReply('web', parent.id, note.id, agents, context, new Map(), 'ready')?.phase,
    'unavailable',
  )
  const stale = threadContext(
    'web',
    'goals',
    parent.id,
    [parent, { ...note, body: 'changed' }],
    quoteReply(note),
  )
  assert.equal(
    goalReply('web', parent.id, note.id, agents, stale, recipients, 'ready')?.phase,
    'unavailable',
  )
})
