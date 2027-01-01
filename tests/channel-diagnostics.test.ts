import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChannelRead, WorkUpdate } from '../shared/production/contracts.ts'
import { channelReads } from '../src/team/channelReads.ts'

const start: WorkUpdate = {
  seq: 1,
  at: 1,
  name: 'Uma',
  role: 'QA',
  agent: 'qa',
  kind: 'finding',
  stage: 'Research',
  text: 'Two taps submitted two forms.',
}
const target: WorkUpdate = {
  ...start,
  seq: 2,
  at: 2,
  text: 'Is the button disabled before the request?',
}
const response: WorkUpdate = {
  ...start,
  agent: 'ui',
  name: 'Ben',
  role: 'Builder',
  seq: 3,
  at: 3,
  kind: 'reply',
  replyTo: 2,
  text: 'It stays enabled until the response.',
}
const read: ChannelRead = {
  at: 2,
  agent: 'Ben',
  human: 0,
  context: [1, 2],
  triggers: [2],
  earlier: [],
  outcome: 'reading',
}

test('the same read keeps its identity as outcomes arrive, showing exact public targets once', () => {
  const [busy] = channelReads([start, target], [read])
  const reply: ChannelRead = { ...read, outcome: 'reply', response: 3, target: 2 }
  const [next, finished] = channelReads(
    [start, target, response],
    [
      reply,
      { ...read, at: 4, earlier: [1], context: [2, 3], triggers: [], human: 1, outcome: 'quiet' },
    ],
  )
  assert.equal(busy.id, finished.id)
  assert.equal(finished.incoming.length, 1)
  assert.equal(finished.incoming[0].text, target.text)
  assert.ok(finished.incoming[0].included && finished.incoming[0].targeted)
  assert.deepEqual(
    finished.context.map((line) => line.seq),
    [1],
  )
  assert.equal(finished.response?.text, response.text)
  assert.equal(next.read.outcome, 'quiet')
  assert.equal(next.response, undefined)
  assert.deepEqual(
    next.earlier.map((line) => line.seq),
    [1],
  )
  assert.deepEqual(
    next.context.map((line) => line.seq),
    [2, 3],
  )
  assert.deepEqual(channelReads([], []), [])
})

test('missing or ambiguous ancestors and tool output cannot become conversation excerpts', () => {
  const tool: WorkUpdate = { ...target, seq: 4, kind: 'action', text: 'Private tool output' }
  for (const rows of [
    [start, response],
    [start, target, target, response],
    [start, target, { ...response, replyTo: 1 }],
  ]) {
    const [entry] = channelReads(
      [...rows, tool],
      [{ ...read, outcome: 'reply', target: 2, response: 3, context: [2, 4] }],
    )
    assert.equal(entry.context[0].text, undefined)
    assert.equal(entry.response?.text, undefined)
    if (rows.length !== 3) assert.equal(entry.incoming[0].text, undefined)
  }
})

test('operator posts remain counts even for reactions and stale reads cannot claim a response', () => {
  const reaction: WorkUpdate = {
    ...response,
    kind: 'reaction',
    replyTo: undefined,
    text: '👍',
    humanReaction: {
      post: 'hidden',
      target: { agent: 'ui', channel: 'general', body: 'Not a public excerpt', created: 1 },
    },
  }
  const trace: ChannelRead = {
    ...read,
    human: 1,
    context: [],
    triggers: [],
    outcome: 'reaction',
    response: 3,
  }
  const [entry] = channelReads([reaction], [trace])
  assert.equal(entry.response?.text, '👍')
  assert.doesNotMatch(JSON.stringify(entry), /Not a public excerpt|hidden/)
  for (const outcome of ['stale', 'cancelled', 'failed', 'quiet', 'reading'] as const)
    assert.equal(channelReads([reaction], [{ ...trace, outcome }])[0].response, undefined)
  assert.equal(
    channelReads([{ ...reaction, text: 'private' }], [trace])[0].response?.text,
    undefined,
  )
  assert.equal(
    channelReads([reaction], [{ ...trace, agent: 'Someone else' }])[0].response?.text,
    undefined,
  )
})

test('a trigger included in earlier context is shown only once', () => {
  const [entry] = channelReads(
    [start, target],
    [{ ...read, triggers: [1, 2], context: [2], earlier: [1] }],
  )
  assert.equal(entry.incoming[0].earlier, true)
  assert.equal(entry.incoming[0].included, false)
  assert.deepEqual(entry.earlier, [])
})
