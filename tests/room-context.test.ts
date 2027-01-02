import { test } from 'node:test'
import assert from 'node:assert/strict'
import { earlierContext } from '../server/production/roomHistory.ts'
import { roomContext } from '../server/production/roomContext.ts'
import { reporter, workConversation } from '../server/production/activity.ts'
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

test('a design question reaches the author of the QA finding even after another teammate speaks', async () => {
  const recipients: string[] = []
  const { room, ticket, stop } = setup(async (raw, _signal, who) => {
    recipients.push(who!.name)
    const context = JSON.parse(raw)
    const target = context.newTargets[0]
    if (target === 'a/1')
      return { target, message: 'Can we keep the editor open while freeing a slot?' }
    if (target === 'a/2') {
      assert.equal(who?.name, 'Mei')
      assert.deepEqual(
        context.messages.map((m: { from: string }) => m.from),
        ['Mei', 'Mira'],
      )
      assert.doesNotMatch(raw, /PRIVATE_BALLOT|separate task/)
      return { target, message: 'Yes. Keep focus on the original draft when the list closes.' }
    }
    return { target: '', message: '' }
  })
  const mei = { id: 'qa', role: 'Reviewer' as const, name: 'Mei', expertise: [] }
  ticket.crew!.reviewers = [mei]
  ticket.plan = 'PRIVATE_BALLOT'
  const qa = reporter(ticket, stop.signal, 'QA', mei, 'Reviewer')
  qa('finding', 'A full draft list loses edits.')
  await room.drain()
  assert.equal(ticket.worklog?.at(-1)?.replyTo, 1)
  reporter(
    ticket,
    stop.signal,
    'Build',
    ticket.crew!.builders[0],
    'Builder',
  )('finding', 'A separate task')
  await room.drain()
  const response = ticket.worklog!.at(-1)!
  assert.equal(response.replyTo, 2)
  assert.equal(response.agent, 'qa')
  assert.equal(response.kind, 'reply')
  assert.equal(workConversation(ticket, stop.signal, 'QA', mei)?.chat, undefined)
  await room.drain()
  await room.drain()
  assert.equal(room.stats.considered, 3)
  assert.deepEqual(recipients.slice(0, 2), ['Mira', 'Mei'])
  room.close()
})

test('a competing worker answer invalidates the pending read without a second answer', async () => {
  let finish!: (choice: { target: string; message: string }) => void
  const { room, ticket, post, stop } = setup(async (raw) => {
    const target = JSON.parse(raw).newTargets[0]
    if (target === 'a/1') return { target, message: 'Where did you see it?' }
    return new Promise((resolve) => (finish = resolve))
  })
  post('finding', 'The pickup time disappeared.')
  await room.drain()
  const active = room.drain()
  const worker = workConversation(ticket, stop.signal, 'Build', ticket.crew!.builders[0])!
  worker.chat!('live', { to: 'a/2', message: 'In the order summary.' })
  finish({ target: 'a/2', message: 'In the checkout.' })
  await active
  assert.equal(ticket.worklog!.filter((r) => r.replyTo === 2).length, 1)
  assert.equal(room.stats.history?.at(-1)?.outcome, 'stale')
  room.close()
})

test('an intervening finding cannot swallow a named handoff or its queued reply across pause', async () => {
  const { room, ticket, post, stop } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    return { target: ctx.newTargets[0], message: 'Which dialog?' }
  })
  post('handoff', 'Can you check the button?', 'Lou')
  const lead = reporter(ticket, stop.signal, 'Build', ticket.crew!.lead, 'Lead')
  lead('finding', 'The billing tab works.')
  await room.drain()
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 1)
  assert.equal(ticket.worklog!.at(-1)?.agent, 'l')
  lead('finding', 'The footer works too.')
  ticket.channelActivity = room.snapshot()
  room.close()
  const resumed = roomContext(
    ticket,
    stop.signal,
    () => [],
    async (raw) => {
      const ctx = JSON.parse(raw)
      return { target: ctx.newTargets[0], message: 'The inventory editor.' }
    },
  )
  await resumed.drain()
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 3)
  assert.equal(ticket.worklog!.at(-1)?.agent, 'm')
  resumed.close()
})

test('a manager answering a new handoff sees the older cross-thread evidence', async () => {
  const { ticket, room, stop, post } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    if (ctx.newTargets.includes('a/2'))
      return { target: 'a/2', message: 'Can we include the draft conflict in the runtime handoff?' }
    return { target: '', message: '' }
  })
  post('finding', 'The draft conflict loses both edits at capacity.')
  await room.drain()
  reporter(
    ticket,
    stop.signal,
    'Build',
    ticket.crew!.lead,
    'Lead',
  )('handoff', 'Please check both versions.', 'Mira')
  await room.drain()
  await room.drain()
  const trace = room.stats.history!.at(-1)!
  assert.equal(trace.agent, 'Lou')
  assert.deepEqual(trace.context, [2, 3])
  assert.deepEqual(trace.earlier, [1])
  room.close()
})

test('an explicit QA handoff outranks an incidental mention and survives a busy room and pause', async () => {
  const { room, ticket, post, stop } = setup(async () => undefined)
  const qa = { id: 'qa', name: 'Uma', role: 'Tester' as const, expertise: [] }
  ticket.crew!.reviewers = [qa]
  ticket.plan = 'PRIVATE_BALLOT'
  post('handoff', 'Can you check the keyboard fix from @Lou?', 'Uma')
  for (let i = 0; i < 12; i++) post('finding', 'Unrelated update ' + i)
  ticket.channelActivity = room.snapshot()
  room.close()
  let raw = ''
  const next = roomContext(
    ticket,
    stop.signal,
    () => [],
    async (ctx) => {
      raw = ctx
      return { target: 'a/1', message: 'Does that include the cancel button?' }
    },
  )
  await next.drain()
  assert.equal(ticket.worklog!.at(-1)?.agent, 'qa')
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 1)
  assert.match(raw, /keyboard fix/)
  assert.doesNotMatch(raw, /PRIVATE_BALLOT/)
  assert.equal(workConversation(ticket, stop.signal, 'QA', qa), undefined)
  next.close()
})
test('a named human question stays addressable outside the last eight messages', async () => {
  const { room, ticket, posts } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    return { target: ctx.newTargets[0], message: '👍' }
  })
  ticket.crew!.reviewers = [{ id: 'qa', name: 'Uma', role: 'Tester', expertise: [] }]
  for (let i = 0; i < 11; i++)
    posts.push({
      repo: 'local/p',
      id: crypto.randomUUID(),
      author: 'You',
      channel: 'iss-1',
      created: i + 1,
      body: i ? 'Update ' + i : '@Uma, the escape key works now!',
    })
  room.human()
  await room.drain()
  assert.equal(ticket.worklog!.at(-1)?.agent, 'qa')
  assert.equal(ticket.worklog!.at(-1)?.humanReaction?.post, posts[0].id)
  room.close()
})

test('a human editing their post while the named public reader thinks invalidates the reaction', async () => {
  const { room, posts, ticket } = setup(async (raw) => {
    const target = JSON.parse(raw).newTargets[0]
    posts[0].body = 'Actually this still fails.'
    return { target, message: '👍' }
  })
  ticket.crew!.reviewers = [{ id: 'qa', name: 'Uma', role: 'Tester', expertise: [] }]
  posts.push({
    repo: 'local/p',
    id: crypto.randomUUID(),
    author: 'You',
    channel: 'iss-1',
    created: 1,
    body: '@Uma, all good.',
  })
  room.human()
  await room.drain()
  assert.equal(room.stats.stale, 1)
  assert.equal(ticket.worklog?.length, 0)
  room.close()
})

test('a two-builder repair handoff includes earlier answers for the second reader even after pause', async () => {
  const seen: string[] = []
  let second = ''
  const decide: RoomDecision = async (raw, _signal, who) => {
    seen.push(who!.name)
    if (who!.name === 'Yara')
      return { target: 'a/1', message: 'I can reproduce it by saving twice.' }
    if (who!.name === 'Mira') second = raw
    return { target: '', message: '' }
  }
  const { room, ticket, stop } = setup(decide)
  ticket.crew!.builders.push({ id: 'y', name: 'Yara', role: 'Builder', expertise: [] })
  reporter(
    ticket,
    stop.signal,
    'Build',
    ticket.crew!.lead,
    'Engineering manager',
  )('handoff', 'Please cover the repeated save.', 'Yara and Mira')
  await room.drain()
  ticket.channelActivity = room.snapshot()
  room.close()
  const resumed = roomContext(ticket, stop.signal, () => [], decide)
  await resumed.drain()
  await resumed.drain()
  assert.deepEqual(seen, ['Yara', 'Mira', 'Lou'])
  assert.match(second, /reproduce it by saving twice/)
  assert.equal(ticket.worklog!.filter((r) => r.replyTo === 1).length, 1)
  resumed.close()
})
test('a multi-mention invites each named person once and carries their response into the next read', async () => {
  const seen: string[] = []
  const { room, ticket, posts } = setup(async (raw, _signal, person) => {
    seen.push(person!.name)
    if (person!.name === 'Mira')
      return { target: JSON.parse(raw).newTargets[0], message: 'I checked the save button.' }
    assert.match(raw, /checked the save button/)
    return { target: '', message: '' }
  })
  posts.push({
    id: crypto.randomUUID(),
    author: 'You',
    repo: 'local/p',
    channel: 'iss-1',
    created: 10,
    body: '@Mira, @Lou and @Mira, how is the fix going?',
  })
  room.human()
  await room.drain()
  await room.drain()
  await room.drain()
  assert.deepEqual(seen, ['Mira', 'Lou'])
  assert.equal(room.stats.failed, 0)
  assert.equal(ticket.worklog?.length, 1)
  room.close()
})
test('pausing a group read retries the interrupted recipient without losing their peer', async () => {
  let done!: (choice: { target: string; message: string }) => void
  const { room, ticket, stop } = setup(async () => new Promise((resolve) => (done = resolve)))
  ticket.crew!.builders.push({ id: 'y', name: 'Yara', role: 'Builder', expertise: [] })
  reporter(
    ticket,
    stop.signal,
    'Build',
    ticket.crew!.lead,
    'Engineering manager',
  )('handoff', 'Please check recovery.', 'Mira and Yara')
  const active = room.drain()
  ticket.channelActivity = room.snapshot()
  room.close()
  done({ target: 'a/1', message: 'Stale reply' })
  await active
  const seen: string[] = []
  const resumed = roomContext(
    ticket,
    stop.signal,
    () => [],
    async (_raw, _signal, who) => {
      seen.push(who!.name)
      return { target: '', message: '' }
    },
  )
  await resumed.drain()
  await resumed.drain()
  assert.deepEqual(seen, ['Mira', 'Yara'])
  assert.equal(ticket.worklog!.length, 1)
  resumed.close()
})

test('a paused multi-mention resumes only the waiting colleague and retains no message text', async () => {
  const seen: string[] = []
  const decide: RoomDecision = async (_raw, _signal, person) => {
    seen.push(person!.name)
    return { target: '', message: '' }
  }
  const { room, ticket, posts, stop } = setup(decide)
  posts.push({
    id: crypto.randomUUID(),
    author: 'You',
    repo: 'local/p',
    channel: 'iss-1',
    created: 10,
    body: '@Mira and @Lou please check the delivery field',
  })
  room.human()
  await room.drain()
  ticket.channelActivity = room.snapshot()
  assert.doesNotMatch(JSON.stringify(ticket.channelActivity), /delivery field/)
  room.close()
  const resumed = roomContext(ticket, stop.signal, () => posts, decide)
  await resumed.drain()
  await resumed.drain()
  assert.deepEqual(seen, ['Mira', 'Lou'])
  resumed.close()
})

test('a direct reader sees a parallel correction, and reconsiders a draft after human steering', async () => {
  const reads: string[] = []
  const { room, ticket, post, posts } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    if (ctx.newTargets[0] === 'a/3')
      return { target: 'a/3', message: 'Can we cover keyboard focus too?' }
    reads.push(raw)
    if (reads.length === 1)
      posts.push({
        author: 'You',
        channel: 'iss-1',
        created: 1,
        id: 'bac2fc30-9060-4b7b-9e81-48ff71b6b7d2',
        body: 'Use the previous button.',
      } as TeamPost)
    return { target: 'a/4', message: reads.length === 1 ? 'Which button?' : 'The previous button.' }
  })
  ticket.worklog!.push(
    {
      at: 1,
      stage: 'QA',
      role: 'Tester',
      seq: 1,
      kind: 'finding',
      agent: 'qa',
      name: 'Chen',
      text: 'Where did it land?',
    },
    {
      at: 2,
      stage: 'QA',
      role: 'Reviewer',
      seq: 2,
      kind: 'reply',
      agent: 'review',
      name: 'Mei',
      replyTo: 1,
      text: 'Save as new draft, still unconfirmed.',
    },
  )
  post('handoff', 'Please check both versions.', 'Lou')
  await room.drain()
  await room.drain()
  assert.equal(room.stats.history!.at(-1)?.outcome, 'cancelled')
  await room.drain()
  assert.match(reads[0], /Save as new draft/)
  assert.match(reads[1], /Use the previous button/)
  assert.doesNotMatch(reads[1], /bac2fc30/)
  assert.equal(ticket.worklog!.at(-1)?.text, 'The previous button.')
  assert.equal(ticket.worklog!.length, 5)
  room.close()
})

test('searching for an older question includes its short answer', () => {
  const base = { at: 1, stage: 'QA' as const, name: 'Chen', role: 'Tester', agent: 'qa' }
  const result = earlierContext(
    [
      {
        ...base,
        seq: 1,
        kind: 'finding',
        text: 'Does the overflow modal preserve keyboard focus?',
      },
      {
        ...base,
        seq: 2,
        agent: 'review',
        name: 'Mei',
        kind: 'reply',
        replyTo: 1,
        text: 'Only in B.',
      },
      { ...base, seq: 3, kind: 'finding', text: 'Inventory totals are correct.' },
    ],
    new Set(),
    'keyboard focus',
    'Lou',
  )
  assert.deepEqual(
    result.map((r) => r.seq),
    [1, 2],
  )
})

test('a builder catches up on public replies in their name without echoing their own tool calls', async () => {
  const { ticket, room, stop } = setup(async (raw) => {
    const target = JSON.parse(raw).newTargets[0]
    return {
      target,
      message: target === 'a/1' ? 'Check focus after retry.' : 'Can we also cover the full list?',
    }
  })
  const worker = workConversation(ticket, stop.signal, 'Build', ticket.crew!.builders[0])!
  const lead = reporter(ticket, stop.signal, 'Build', ticket.crew!.lead, 'Lead')
  lead('handoff', 'Fix stale feedback.', 'Mira')
  assert.equal(worker.read!('before').messages.length, 1)
  await room.drain()
  assert.equal(worker.notify!(), 'general')
  const reply = worker.read!('after').messages[0].responses![0]
  assert.deepEqual(room.snapshot().history![0].workerContext, [{ name: 'Mira', via: 'tool' }])
  assert.equal(reply.from, 'Mira')
  assert.equal(reply.message, 'Check focus after retry.')
  assert.equal(reply.target, undefined)
  assert.deepEqual(worker.chat!('self', { to: 'a/2', message: '👍' }), { sent: false })
  await room.drain()
  assert.equal(worker.notify!(), 'direct')
  const question = worker.read!('question').messages[0]
  assert.equal(question.message, reply.message)
  assert.equal(question.responses![0].target, 'a/3')
  assert.deepEqual(
    worker.chat!('answer', { to: 'a/3', message: 'I reproduced it with 30 drafts.' }),
    { sent: true },
  )
  assert.equal(worker.notify!(), false)
  assert.deepEqual(worker.read!('done').messages, [])
  const resumed = workConversation(ticket, stop.signal, 'Build', ticket.crew!.builders[0])!
  assert.match(resumed.prompt, /Check focus after retry/)
  assert.deepEqual(room.snapshot().history![0].workerContext, [
    { name: 'Mira', via: 'tool' },
    { name: 'Mira', via: 'prompt' },
  ])
  workConversation(ticket, stop.signal, 'Build', ticket.crew!.lead, true)
  assert.equal(room.snapshot().history![0].workerContext?.length, 2)
  assert.deepEqual(resumed.read!('fresh').messages, [])
  room.close()
})

test('a clarification reaches the original asker across pause, without a recursive question loop', async () => {
  const recipients: string[] = []
  const decide: RoomDecision = async (raw, _signal, who) => {
    const ctx = JSON.parse(raw)
    recipients.push(who!.name)
    const target = ctx.newTargets[0]
    if (target === 'a/1')
      return { target, message: 'Where should focus land if the middle row is removed?' }
    if (target === 'a/2')
      return { target, message: 'The next row. Does that match what you had in mind?' }
    if (target === 'a/3') return { target, message: 'Yes, on the same action. Can you check that?' }
    return { target, message: 'Can you repeat that?' }
  }
  const { room, ticket, post, stop } = setup(decide)
  post('finding', 'Deleting a draft moves focus.')
  await room.drain()
  await room.drain()
  ticket.channelActivity = room.snapshot()
  assert.deepEqual(ticket.channelActivity.pendingReplies, [3])
  room.close()
  const resumed = roomContext(ticket, stop.signal, () => [], decide)
  await resumed.drain()
  assert.deepEqual(recipients, ['Lou', 'Mira', 'Lou'])
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 3)
  assert.deepEqual(resumed.stats.history!.at(-1)?.context, [1, 2, 3])
  assert.deepEqual(resumed.snapshot().pendingReplies, [])
  await resumed.drain()
  ticket.channelActivity = resumed.snapshot()
  resumed.close()
  const again = roomContext(ticket, stop.signal, () => [], decide)
  await again.drain()
  assert.equal(recipients.length, 3)
  again.close()
})

test('a direct answer without a question does not request another turn', async () => {
  const { room, post } = setup(async (raw) => {
    const target = JSON.parse(raw).newTargets[0]
    return { target, message: target === 'a/1' ? 'Which control?' : 'The next button.' }
  })
  post('finding', 'Focus moved.')
  await room.drain()
  await room.drain()
  await room.drain()
  assert.equal(room.stats.considered, 2)
  assert.deepEqual(room.snapshot().pendingReplies, [])
  room.close()
})

test('a legacy channel without a pending queue never replays an already settled direct reply', async () => {
  const { room, ticket, stop, post } = setup(async (raw) => {
    const target = JSON.parse(raw).newTargets[0]
    return { target, message: target === 'a/1' ? 'Which draft?' : 'The second one.' }
  })
  post('finding', 'Focus moved after deletion.')
  await room.drain()
  await room.drain()
  ticket.channelActivity = room.snapshot()
  delete ticket.channelActivity.pendingReplies
  room.close()
  const resumed = roomContext(
    ticket,
    stop.signal,
    () => [],
    async () => ({ target: 'a/3', message: 'Should not fire.' }),
  )
  await resumed.drain()
  assert.equal(ticket.worklog!.length, 3)
  assert.equal(resumed.stats.considered, 2)
  resumed.close()
})

test('a reply can ping two specialists, resume the remaining reader and receive a reaction', async () => {
  const seen: string[] = []
  const decide: RoomDecision = async (raw) => {
    const context = JSON.parse(raw)
    seen.push(context.teammate.name)
    if (seen.length === 1)
      return { target: 'a/1', message: '@Uma Li, @Chen and @Chen please check focus.' }
    assert.equal(context.mentioned, true)
    assert.deepEqual(
      context.messages.map((m: { seq: number }) => m.seq),
      [1, 2],
    )
    return seen.length === 2 ? { target: 'a/2', message: '👀' } : { target: '', message: '' }
  }
  const { ticket, post, room, stop } = setup(decide)
  ticket.crew!.reviewers = ['Uma Li', 'Chen'].map((name) => ({
    name,
    role: 'Tester' as const,
    id: name,
    expertise: [],
  }))
  post('finding', 'The dialog closes early.')
  await room.drain()
  await room.drain()
  ticket.channelActivity = room.snapshot()
  room.close()
  assert.deepEqual(ticket.channelActivity.pendingAudience, [{ seq: 2, members: ['Chen'] }])
  const resumed = roomContext(ticket, stop.signal, () => [], decide)
  await resumed.drain()
  await resumed.drain()
  assert.deepEqual(seen, ['Lou', 'Uma Li', 'Chen'])
  assert.equal(ticket.worklog!.at(-1)?.kind, 'reaction')
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 2)
  resumed.close()
})

test('pings can forward an exchange but never repeat a directed ping loop', async () => {
  const seen: string[] = []
  const { room, ticket, post } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    seen.push(ctx.teammate.name)
    return {
      target: ctx.newTargets[0],
      message: (seen.length % 2 ? '@Uma' : '@Lou') + ' check ' + seen.length,
    }
  })
  ticket.crew!.reviewers = [{ name: 'Uma', id: 'u', role: 'Tester', expertise: [] }]
  post('finding', 'What changed?')
  for (let i = 0; i < 8; i++) await room.drain()
  assert.deepEqual(seen, ['Lou', 'Uma', 'Lou'])
  room.close()
})

test('a public answer to a human can ping a teammate without redirecting the reply', async () => {
  const { room, posts, ticket } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    return {
      target: ctx.newTargets[0],
      message: ctx.teammate.name === 'Lou' ? '@Mira please check that.' : '👍',
    }
  })
  posts.push({
    id: 'ba559e58-f64b-469a-ab1b-8bf45849105f',
    author: 'You',
    channel: 'iss-1',
    repo: 'local/p',
    body: '@Lou can someone check this?',
    created: Date.now(),
  })
  room.human()
  await room.drain()
  await room.drain()
  assert.equal(ticket.worklog![0].to, 'You')
  assert.equal(ticket.worklog!.at(-1)?.name, 'Mira')
  assert.equal(ticket.worklog!.at(-1)?.kind, 'reaction')
  room.close()
})

test('a question waits without chatter until its owner publishes evidence, then follows the original thread after pause', async () => {
  const calls: string[] = []
  const decide: RoomDecision = async (raw) => {
    const ctx = JSON.parse(raw)
    calls.push(ctx.teammate.name)
    if (calls.length === 1) return { target: 'a/1', message: 'Did Tab return to Save?' }
    if (calls.length === 2) {
      assert.equal(ctx.canWaitForFinding, true)
      return { target: '', message: '', waitForFinding: true }
    }
    if (ctx.newObservation) {
      assert.equal(ctx.canWaitForFinding, false)
      assert.ok(
        ctx.earlier.some(
          (m: { seq: number; message: string }) =>
            m.seq === ctx.newObservation && m.message === 'Tab returned to Save.',
        ),
      )
      return { target: 'a/2', message: 'Yes, the Save button received focus.' }
    }
    return { target: '', message: '' }
  }
  const { room, ticket, stop, post } = setup(decide)
  ticket.turn = { kind: 'building', agents: ['m'] }
  post('finding', 'I am checking the recovery dialog.')
  await room.drain()
  await room.drain()
  post('action', 'Checking the project files')
  await room.drain()
  assert.deepEqual(calls, ['Lou', 'Mira'])
  assert.equal(ticket.worklog!.filter((r) => r.kind === 'reply').length, 1)
  ticket.channelActivity = room.snapshot()
  room.close()
  const resumed = roomContext(ticket, stop.signal, () => [], decide)
  await resumed.drain()
  assert.equal(calls.length, 2)
  post('finding', 'Tab returned to Save.')
  await resumed.drain()
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 2)
  assert.equal(ticket.worklog!.at(-1)?.name, 'Mira')
  await resumed.drain()
  await resumed.drain()
  assert.deepEqual(calls, ['Lou', 'Mira', 'Mira', 'Lou'])
  assert.deepEqual(resumed.stats.pendingObservations, [])
  resumed.close()
})

test('a new attempt or another reader cannot answer an old deferred question', async () => {
  const calls: string[] = []
  const { ticket, room, post, stop } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    calls.push(ctx.teammate.name)
    if (calls.length === 1) return { target: 'a/1', message: 'Which button?' }
    return { target: '', message: '', waitForFinding: true }
  })
  ticket.turn = { kind: 'building', agents: ['m'] }
  post('finding', 'Focus moved.')
  await room.drain()
  await room.drain()
  reporter(
    ticket,
    stop.signal,
    'Build',
    ticket.crew!.lead,
    'Lead',
  )('finding', 'Checking the other view.')
  post('started', 'Checking a new copy.')
  post('finding', 'The confirmation closed.')
  await room.drain()
  await room.drain()
  assert.deepEqual(calls, ['Lou', 'Mira', 'Lou'])
  assert.equal(ticket.worklog!.filter((r) => r.replyTo === 2).length, 0)
  room.close()
})

test('open QA updates reach different perspectives, but ownership and direct pings take priority', async () => {
  const readers: string[] = []
  const { room, ticket, stop, post } = setup(async (_raw, _signal, who) => {
    readers.push(who!.name)
    return { target: '', message: '' }
  })
  const qa = { id: 'review', name: 'Uma', role: 'Tester' as const, expertise: [] }
  ticket.crew!.reviewers = [qa]
  ticket.crew!.quality = { id: 'quality', name: 'Chen', role: 'Lead', expertise: [] }
  const report = reporter(ticket, stop.signal, 'QA', qa, 'Tester')
  report('finding', 'Inventory showed zero.')
  await room.drain()
  report('finding', 'Labels wrap on small screens.')
  await room.drain()
  assert.deepEqual(readers, ['Chen', 'Mira'])
  post('finding', 'Preserving the editor caret when freeing a slot.')
  await room.drain()
  report('finding', 'The editor caret moved unexpectedly.')
  await room.drain()
  assert.equal(readers.at(-1), 'Mira')
  assert.match(room.stats.history!.at(-1)!.reason!, /Related public update #3/)
  report('finding', '@Chen the editor caret moved again.')
  await room.drain()
  assert.equal(readers.at(-1), 'Chen')
  assert.equal(room.stats.considered, 5)
  room.close()
})

for (const scenario of ['busy channel', 'emoji acknowledgement', 'legacy snapshot'] as const) {
  test('deferred QA question survives ' + scenario + ' and a restart', async () => {
    let step = 0
    const observations: number[] = []
    const decide: RoomDecision = async (raw) => {
      const ctx = JSON.parse(raw)
      step++
      if (step === 1) return { target: 'a/1', message: 'Is Save visible at 320px?' }
      if (step === 2) return { target: '', message: '', waitForFinding: true }
      if (ctx.newObservation) {
        observations.push(ctx.newObservation)
        return { target: 'a/2', message: 'Yes, Save is visible at 320px.' }
      }
      return { target: '', message: '' }
    }
    const { room, ticket, post, stop } = setup(decide)
    ticket.turn = { kind: 'building', agents: ['m'] }
    post('finding', 'Checking narrow screens.')
    await room.drain()
    await room.drain()
    if (scenario === 'busy channel') {
      const other = reporter(ticket, stop.signal, 'Build', ticket.crew!.lead, 'Lead')
      for (let i = 0; i < 45; i++) {
        other('finding', 'Inventory row ' + i + ' checked.')
        await room.drain()
      }
      assert.equal(room.stats.history!.length, 40)
    } else if (scenario === 'emoji acknowledgement') {
      ticket.worklog!.push({
        ...ticket.worklog![0],
        seq: 3,
        kind: 'reaction',
        replyTo: 2,
        text: '👀',
      })
    }
    ticket.channelActivity = room.snapshot()
    if (scenario === 'legacy snapshot') {
      ticket.channelActivity.history!.at(-1)!.deferred = { member: 'm', after: 2 }
      delete ticket.channelActivity.pendingObservations
    }
    room.close()
    const resumed = roomContext(ticket, stop.signal, () => [], decide)
    assert.equal(resumed.stats.pendingObservations!.length, 1)
    await resumed.drain()
    assert.deepEqual(observations, [])
    post('finding', 'Save fits at 320px.')
    const seq = ticket.worklog!.at(-1)!.seq
    for (let i = 0; i < 4; i++) await resumed.drain()
    post('finding', 'Save fits at 375px too.')
    await resumed.drain()
    resumed.close()
    assert.deepEqual(observations, [seq])
    assert.equal(
      ticket.worklog!.filter((r) => r.kind === 'reply' && r.replyTo === 2 && r.name === 'Mira')
        .length,
      1,
    )
  })
}

test('a tester correcting a finding while composing supersedes the pending answer', async () => {
  let step = 0
  const { room, ticket, post } = setup(async (raw) => {
    const ctx = JSON.parse(raw)
    step++
    if (step === 1) return { target: 'a/1', message: 'Is Save visible?' }
    if (step === 2) return { target: '', message: '', waitForFinding: true }
    if (ctx.newObservation === 3) {
      post('finding', 'Correction: Save is hidden after expanding options.')
      return { target: 'a/2', message: 'Yes, it is visible.' }
    }
    if (ctx.newObservation === 4) return { target: 'a/2', message: 'Only with options collapsed.' }
    return { target: '', message: '' }
  })
  ticket.turn = { kind: 'building', agents: ['m'] }
  post('finding', 'Trying Save.')
  await room.drain()
  await room.drain()
  post('finding', 'Save is visible.')
  await room.drain()
  await room.drain()
  room.close()
  assert.deepEqual(
    ticket.worklog!.filter((r) => r.replyTo === 2).map((r) => r.text),
    ['Only with options collapsed.'],
  )
  assert.deepEqual(room.stats.pendingObservations, [])
})

test('a human question reaches the tester who published the relevant result despite newer engineering chatter', async () => {
  const reads: {
    teammate: { name: string }
    newTargets: string[]
    messages: unknown[]
    earlier: unknown[]
  }[] = []
  const { ticket, room, posts, post, stop } = setup(async (raw) => {
    const input = JSON.parse(raw)
    reads.push(input)
    return input.newTargets[0]?.startsWith('post/')
      ? { target: input.newTargets[0], message: '👍' }
      : { target: '', message: '' }
  })
  const tester = { id: 'qa', name: 'Uma', role: 'Tester' as const, expertise: ['Browser testing'] }
  ticket.crew!.reviewers = [tester]
  reporter(
    ticket,
    stop.signal,
    'QA',
    tester,
    'Tester',
  )('finding', 'The second window updated automatically after discarding the draft.')
  await room.drain()
  posts.push({
    id: crypto.randomUUID(),
    repo: 'local/p',
    channel: 'iss-1',
    author: 'You',
    body: 'Did the second window update automatically or did it need a refresh?',
    created: Date.now(),
  })
  room.human()
  for (let i = 0; i < 10; i++) post('finding', 'Inventory quantity check ' + i)
  await room.drain()
  await room.drain()
  assert.equal(reads.length, 2)
  assert.equal(reads[1].teammate.name, 'Uma')
  assert.deepEqual(reads[1].newTargets, ['post/' + posts[0].id])
  assert.match(JSON.stringify(reads[1].earlier), /second window updated/)
  assert.equal(ticket.worklog!.at(-1)?.humanReaction?.post, posts[0].id)
  assert.equal(ticket.worklog!.at(-1)?.name, 'Uma')
  assert.doesNotMatch(JSON.stringify(room.snapshot()), /second window|refresh/)
  room.close()
})

test('public expertise can invite an independent reviewer without injecting chat into the private review', async () => {
  const readers: string[] = []
  const { ticket, room, posts, post, stop } = setup(async (raw) => {
    const input = JSON.parse(raw)
    readers.push(input.teammate.name)
    return { target: '', message: '' }
  })
  const reviewer = {
    id: 'r',
    name: 'Mei',
    role: 'Reviewer' as const,
    expertise: ['Keyboard accessibility'],
  }
  ticket.crew!.reviewers = [reviewer]
  ticket.turn = { kind: 'review', agents: ['r'] }
  post('finding', 'The keyboard focus is now visible.')
  await room.drain()
  for (const body of [
    'Can someone check accessibility?',
    '@Lou what about keyboard accessibility?',
  ]) {
    posts.push({
      id: crypto.randomUUID(),
      repo: 'local/p',
      channel: 'iss-1',
      author: 'You',
      body,
      created: Date.now(),
    })
    room.human()
    await room.drain()
  }
  assert.deepEqual(readers, ['Mei', 'Mei', 'Lou'])
  const privateReview = workConversation(ticket, stop.signal, 'Build', reviewer, true)
  assert.equal(privateReview?.chat, undefined)
  assert.equal(privateReview?.read, undefined)
  assert.doesNotMatch(privateReview?.prompt ?? '', /accessibility|keyboard/)
  room.close()
})

test('a long earlier status with incidental UI vocabulary cannot claim an unrelated conversation', async () => {
  const readers: string[] = []
  const { ticket, room, post, stop } = setup(async (raw) => {
    readers.push(JSON.parse(raw).teammate.name)
    return { target: '', message: '' }
  })
  const tester = { id: 'q', name: 'Uma', role: 'Tester' as const, expertise: ['Browser testing'] }
  ticket.crew!.reviewers = [tester]
  ticket.crew!.lead!.expertise = ['Synchronization']
  const check = reporter(ticket, stop.signal, 'QA', tester, 'Tester')
  check(
    'finding',
    'Double clicking moved the workspace order once. Escape dismissed customization and returned to Settings. The compact dialog keeps preference rows visible.',
  )
  await room.drain()
  post(
    'finding',
    'The compact dialog shows essential fields first. Settings diagnostics stay collapsed. Synchronization worked across desks when I removed a saved draft.',
  )
  await room.drain()
  assert.equal(readers.at(-1), 'Lou')
  assert.equal(room.stats.history!.at(-1)?.reason, 'Matched teammate expertise')
  post('finding', 'Double clicking changed the workspace order twice and dismissed customization.')
  await room.drain()
  assert.equal(readers.at(-1), 'Uma')
  assert.equal(room.stats.history!.at(-1)?.reason, 'Related public update #1')
  room.close()
})
