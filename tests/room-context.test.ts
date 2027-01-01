import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roomContext } from '../server/production/roomContext.ts'
import { reporter } from '../server/production/activity.ts'
import type { RoomDecision } from '../server/production/roomDecision.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import type { TeamPost } from '../shared/contracts.ts'

function setup(decide: RoomDecision) {
  const lead = { id: 'l', role: 'Lead' as const, name: 'Lou', expertise: [] }
  const builder = { id: 'm', role: 'Builder' as const, name: 'Mira', expertise: [] }
  const ticket = {
    id: 'a',
    phase: 'building',
    conversational: true,
    title: 'Inventory',
    crew: { lead, builders: [builder], reviewers: [] },
  } as unknown as Ticket
  const stop = new AbortController()
  const posts: TeamPost[] = []
  const room = roomContext(ticket, stop.signal, () => posts, decide)
  const post = reporter(ticket, stop.signal, 'Build', builder, 'Builder')
  return { room, ticket, post, posts, stop }
}

test('channel batches findings and ties an actual reaction to its source without recursive reads', async () => {
  const { room, ticket, post } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    assert.equal(ctx.teammate.name, 'Lou')
    assert.deepEqual(ctx.newTargets, ['a/2', 'a/3'])
    return { target: 'a/2', message: '🙌' }
  })
  post('action', 'Inspecting')
  post('finding', 'Inventory loads.')
  post('finding', 'The count updates too.')
  await room.drain()
  await room.drain()
  assert.equal(room.stats.considered, 1)
  assert.equal(room.stats.sent, 1)
  assert.equal(ticket.worklog?.at(-1)?.replyTo, 2)
  const trace = room.stats.history![0]
  assert.equal(trace.outcome, 'reaction')
  assert.equal(trace.response, 4)
  assert.equal(trace.target, 2)
  assert.doesNotMatch(JSON.stringify(room.stats), /Inventory loads|Inspecting|🙌/)
  room.close()
})

test('older relevant findings resurface while late reads cannot publish across a pause', async () => {
  let resolve!: (v: { target: string; message: string }) => void
  const pending = new Promise<{ target: string; message: string }>((r) => (resolve = r))
  const { room, ticket, post, stop } = setup(async () => pending)
  post('finding', 'Stock handoff owner disappeared.')
  for (let i = 0; i < 10; i++) post('finding', 'Checking workspace ' + i)
  post('finding', 'Handoff owner still missing.')
  const active = room.drain()
  assert.ok(room.stats.history![0].earlier.includes(1))
  stop.abort()
  resolve({ target: 'a/12', message: '👍' })
  await active
  assert.equal(ticket.worklog?.length, 12)
  assert.equal(room.stats.history![0].outcome, 'cancelled')
})

test('human reply does not wake another agent, duplicate notifications do not spend a turn', async () => {
  const { room, ticket, posts } = setup(async () => ({
    target: 'post/ba559e58-f64b-469a-ab1b-8bf45849105f',
    message: 'That explains the mismatch.',
  }))
  posts.push({
    id: 'ba559e58-f64b-469a-ab1b-8bf45849105f',
    author: 'You',
    channel: 'iss-1',
    repo: 'local/p',
    body: 'I also opened a second window.',
    created: Date.now(),
  })
  room.human()
  room.human()
  await room.drain()
  await room.drain()
  assert.equal(room.stats.considered, 1)
  assert.equal(ticket.worklog?.at(-1)?.to, 'You')
  assert.equal(room.stats.sent, 1)
  room.close()
})

test('silence, invalid target, runner failure, and a changed team stay distinguishable', async () => {
  let turn = 0
  const { room, post, ticket } = setup(async () => {
    turn++
    if (turn === 1) return { target: '', message: '' }
    if (turn === 2) return { target: 'b/1', message: '👀' }
    if (turn === 3) throw Error('private diagnostic')
    ticket.crew = structuredClone(ticket.crew)
    return { target: 'a/4', message: '👍' }
  })
  for (let i = 0; i < 4; i++) {
    post('finding', 'Observation ' + i)
    await room.drain()
  }
  assert.deepEqual(
    room.stats.history!.map((h) => h.outcome),
    ['quiet', 'failed', 'failed', 'stale'],
  )
  assert.doesNotMatch(JSON.stringify(room.stats), /private diagnostic/)
  assert.equal(ticket.worklog?.length, 4)
  room.close()
})

test('unread handoff and finding survive a pause but a quiet read is final', async () => {
  const { post, ticket, stop } = setup(async () => undefined)
  post('finding', 'Focus moves before the draft is saved.')
  post('handoff', 'Please check the original draft.', 'Lou')
  stop.abort()
  const read = async () => {
    const listener = roomContext(
      ticket,
      new AbortController().signal,
      () => [],
      async () => ({ target: '', message: '' }),
    )
    await listener.drain()
    listener.close()
  }
  await read()
  await read()
  const records = ticket.channelActivity!.history!
  assert.equal(records.length, 1)
  assert.deepEqual(records[0].triggers, [1, 2])
  assert.equal(records[0].agent, 'Lou')
  assert.equal(records[0].outcome, 'quiet')
})
