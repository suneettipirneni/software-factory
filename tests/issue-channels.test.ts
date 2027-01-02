import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeNames } from '../src/team/activeNames.ts'
import { comparisonThreads } from '../src/team/comparisonThreads.ts'
import { channelHistory } from '../src/team/channelHistory.ts'
import { channelTimeline, workMessages, workLabel, workPhase } from '../src/team/workMessages.ts'
import { reviewItems } from '../src/production/reviews.ts'
import { createLanding } from '../server/production/lander.ts'
import type { ProductionState, Ticket, WorkUpdate } from '../shared/production/contracts.ts'

const project = 'local/one'
const source = {
  id: 'origin',
  created: 1,
  body: 'Private request',
  author: 'You',
  channel: '@manager',
  repo: project,
}
function fixture(phase: Ticket['phase'] = 'researching') {
  const ticket: Ticket = {
    id: 'one',
    title: 'Fix payment',
    source: 'Chat',
    sources: ['Chat'],
    verify: 'node --test',
    claim: 'No double charge',
    goal: 'Reliable',
    principle: 'Correct',
    models: ['a', 'b', 'c', 'd'],
    base: '0'.repeat(40),
    phase,
    conversational: true,
    boardIssue: 'ISS-7',
    boardSnapshot: { title: 'Refund once', description: 'Private details' },
    origins: [
      {
        kind: 'team',
        thread: {
          root: source.id,
          selected: source.id,
          channel: source.channel,
          messages: [{ id: source.id, created: source.created, author: 'You', body: source.body }],
        },
      },
    ],
  }
  const data: ProductionState = {
    revision: 1,
    tickets: [ticket],
    landing: createLanding(),
    skills: { 'design-principles': 'A', 'project-goals': 'B', 'empirical-research': 'C' },
    history: [],
    trials: [],
  }
  const links = (posts = [source]) => comparisonThreads(posts, project, data, reviewItems(data))
  return { data, ticket, links }
}
test('the admitted issue gets one room, one handoff and a channel-local decision even after correction', () => {
  const { data, ticket, links } = fixture('backlog')
  assert.equal(links().rooms.size, 0)
  ticket.phase = 'researching'
  const first = links()
  assert.equal(first.handoffs.get(source), 'iss-7')
  assert.equal(first.byRoot.has(source), false)
  assert.equal(first.timeline.has(source), false)
  const room = first.rooms.get('iss-7')!
  assert.equal(first.byRoot.get(room.anchor)?.[0].ticket, ticket)
  assert.equal(first.timeline.get(room.anchor)?.length, 1)
  const context = channelHistory(
    project,
    room.anchor.channel,
    [room.anchor],
    { parents: new Map(), finalReplies: new Map() },
    undefined,
    undefined,
    room,
  )!
  assert.match(context, /Refund once/)
  assert.doesNotMatch(context, /Private/)
  ticket.phase = 'returned'
  data.tickets.push({
    ...ticket,
    id: 'two',
    previous: 'one',
    phase: 'decision',
    error: 'Which method?',
  })
  const corrected = links()
  assert.equal(corrected.rooms.size, 1)
  assert.equal(corrected.roomByTicket.has('one'), false)
  assert.equal(corrected.requests.length, 1)
  assert.equal(corrected.requests[0].post, corrected.rooms.get('iss-7')?.anchor)
  assert.equal(corrected.requests[0].question, true)
  assert.equal(links([{ ...source, body: 'edited' }]).handoffs.size, 0)
  assert.equal(links([]).rooms.size, 1)
})
test('an existing user channel cannot become a steering target and another project cannot reserve its name', () => {
  const { links } = fixture()
  const existing = {
    ...source,
    id: 'created',
    author: 'Factory',
    body: 'Channel created',
    channel: 'iss-7',
  }
  assert.deepEqual([...links([existing, source]).rooms.keys()], ['iss-7-work'])
  assert.deepEqual([...links([{ ...existing, repo: 'two' }, source]).rooms.keys()], ['iss-7'])
})
test('findings share the channel clock, commands stay optional and a stopped turn stops broadcasting activity', () => {
  const { links, ticket } = fixture()
  const event = (seq: number, kind: WorkUpdate['kind'], text: string, agent = 'A'): WorkUpdate => ({
    seq,
    at: seq + 1,
    agent,
    name: agent,
    role: 'Engineer',
    stage: 'Research',
    text,
    kind,
  })
  ticket.turn = { kind: 'building', agents: ['A'] }
  ticket.worklog = [
    event(1, 'finding', 'Before'),
    event(3, 'handoff', 'After', 'B'),
    event(4, 'finding', 'Before'),
    event(5, 'action', 'Running'),
  ]
  const state = links()
  const anchor = state.rooms.get('iss-7')!.anchor
  const message = { ...anchor, id: 'user', author: 'You', body: 'Please clarify', created: 3 }
  const original = [anchor, message]
  const rows = channelTimeline(original, state.timeline)
  assert.deepEqual(
    rows.map((r) => r.body),
    [anchor.body, 'Before', 'Please clarify', 'After', 'Running'],
  )
  assert.deepEqual(original, [anchor, message])
  assert.deepEqual(
    workMessages(ticket, anchor, { ticket: ticket.id, agent: 'B', details: false }).map(
      (x) => x.author,
    ),
    ['B'],
  )
  assert.equal(workMessages(ticket, anchor, { ticket: 'old', agent: 'B', details: true }).length, 3)
  ticket.phase = 'cancelled'
  const followB = { ticket: ticket.id, agent: 'B', details: false }
  const focused = (id: string) =>
    channelTimeline(original, state.timeline, followB, id)
      .filter((row) => 'activity' in row)
      .map((row) => row.body)
  assert.deepEqual(focused('work-' + ticket.id + '-1'), ['Before', 'After'])
  assert.deepEqual(focused('work-' + ticket.id + '-5'), ['After', 'Running'])
  assert.deepEqual(focused('work-elsewhere-1'), ['After'])
  assert.deepEqual(focused('work-' + ticket.id + '-999'), ['After'])
  assert.deepEqual(
    channelTimeline(original, state.timeline, 'search')
      .filter((row) => 'activity' in row)
      .map((row) => row.body),
    ['Before', 'After', 'Before', 'Running'],
  )
  assert.deepEqual(
    channelTimeline(original, state.timeline).map((r) => r.body),
    ['Before', 'Please clarify', 'After', anchor.body],
  )
  assert.equal(
    workMessages(ticket, anchor, { ticket: ticket.id, agent: '', details: true }).length,
    4,
  )
})

test('concurrent Team controls distinguish goals even when their titles match', () => {
  const first = { title: 'Fix defaults', id: '11111111-a' }
  const second = { ...first, id: '22222222-b' }
  for (const action of [
    'Stop work',
    'Resume work',
    'Retry work',
    'Show activity',
    'Follow teammate',
    'Resume verification',
  ]) {
    assert.notEqual(workLabel(first, action), workLabel(second, action))
    assert.ok(workLabel(first, action).includes(first.title))
    assert.ok(workLabel({ ...first, boardIssue: 'ISS-1' }, action).includes('ISS-1'))
  }
})

test('issue discussion knows public findings, without private intake or command output', () => {
  const { ticket, links } = fixture()
  ticket.worklog = [
    {
      seq: 1,
      at: 1,
      kind: 'finding',
      stage: 'Build',
      name: 'Ben',
      agent: 'ben',
      role: 'Builder',
      text: 'A timeout duplicates drafts.',
    },
    {
      seq: 2,
      at: 2,
      kind: 'action',
      stage: 'Build',
      name: 'Ben',
      agent: 'ben',
      role: 'Builder',
      text: 'LOCAL_OUTPUT',
    },
  ]
  const room = links().rooms.get('iss-7')!
  const context = channelHistory(
    project,
    room.anchor.channel,
    [room.anchor],
    { parents: new Map(), finalReplies: new Map() },
    undefined,
    undefined,
    room,
  )!
  assert.match(context, /timeout duplicates drafts/)
  assert.doesNotMatch(context, /Private request|LOCAL_OUTPUT/)
})

test('a public chat goal follows its exact board ticket, without rewriting the brief or publishing DMs', () => {
  const { ticket, data } = fixture()
  delete ticket.boardIssue
  delete ticket.boardSnapshot
  const links = [{ ticket: ticket.id, id: 'ISS-1' }]
  const lookup = (rows = links, repo = project) =>
    comparisonThreads([], project, data, [], { project: repo, links: rows }).rooms
  assert.equal(lookup().size, 0)
  const origin = ticket.origins![0]
  if (origin.kind !== 'team') throw Error('Team origin required')
  origin.thread.channel = 'general'
  assert.equal(lookup().get('iss-1')?.ticket, ticket)
  assert.equal(ticket.boardIssue, undefined)
  assert.equal(lookup(links, 'another').size, 0)
  assert.equal(lookup([{ id: 'ISS-1', ticket: 'different' }]).size, 0)
  assert.equal(lookup([...links, { id: 'ISS-2', ticket: ticket.id }]).size, 0)
  assert.equal(lookup([]).size, 0)
})

test('the channel shows the current review and correction instead of a permanent Build label', () => {
  const phase = 'building'
  assert.equal(workPhase({ phase }), 'Build')
  assert.equal(
    workPhase({ phase, turn: { kind: 'building', agents: [], correction: 15, rechecking: true } }),
    'Verifying submission',
  )
  assert.equal(workPhase({ phase, turn: { kind: 'review', agents: [] } }), 'Independent review')
  assert.equal(
    workPhase({ phase, turn: { kind: 'building', agents: [], correction: 3 } }),
    'Correction 3',
  )
  assert.equal(
    workPhase({ phase, turn: { kind: 'review', agents: [], correction: 3 } }),
    'Correction 3 · Review',
  )
  assert.equal(workPhase({ phase, turn: { kind: 'browser', agents: [] } }), 'Browser testing')
  assert.equal(workPhase({ phase, turn: { kind: 'acceptance', agents: [] } }), 'QA')
  assert.equal(workPhase({ phase, turn: { kind: 'adversary', agents: [] } }), 'Product review')
})

test('chat shows only the remaining active participants, even after reassignment', () => {
  const turn: NonNullable<Ticket['turn']> = {
    kind: 'building',
    agents: ['b', 'a'],
    participants: [
      { id: 'a', name: 'Ben' },
      { id: 'b', name: 'Yara' },
    ],
  }
  assert.equal(activeNames({ phase: 'building', turn }), 'Yara & Ben')
  turn.agents = ['b', 'b', 'unknown']
  assert.equal(activeNames({ phase: 'building', turn }), 'Yara')
  assert.equal(activeNames({ phase: 'paused', turn }), '')
  assert.equal(activeNames({ phase: 'building' }), '')
})
