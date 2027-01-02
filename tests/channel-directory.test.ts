import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { channelDirectory } from '../server/codex/channelDirectory.ts'
import type { TeamPost, LocalState } from '../shared/contracts.ts'
import type { Ticket } from '../shared/production/contracts.ts'

const project = 'local/demo'
const post = (n: number, body: string, extra: Partial<TeamPost> = {}): TeamPost => ({
  repo: project,
  id: 'p' + n,
  created: n,
  channel: 'engineering',
  author: 'You',
  body,
  ...extra,
})
test('summaries, search and source context stay in their project and respect removals', (t) => {
  const db = openStore('/tmp/demo', ':memory:')
  t.after(() => db.close())
  const rows = Array.from({ length: 15 }, (_, i) => post(i, 'Report ' + i))
  rows[0].pinned = true
  rows.push(
    post(16, 'Privacy sentinel', { channel: '@Jo' }),
    post(17, 'Privacy sentinel', { localOnly: true }),
    post(18, 'Privacy sentinel', { parent: 'p17' }),
    post(19, 'Privacy sentinel', { repo: 'local/other' }),
    post(20, 'Privacy sentinel', { author: 'Unknown agent' }),
    post(21, 'Privacy sentinel', { memoryReceipt: { phase: 'removed', scope: 'personal' } }),
    post(22, 'Privacy sentinel token=abcdefghi'),
    post(23, 'Privacy sentinel', { assignment: true }),
    post(24, 'Privacy sentinel', { channel: '@dm' }),
    post(25, 'Privacy sentinel', { parent: 'p24' }),
    post(26, 'Privacy sentinel'),
    post(26, 'Privacy sentinel'),
  )
  db.save({ key: 'team', value: rows })
  const read = (args: unknown) => db.readChannels(project, args)
  const first = read({})
  assert.ok(first.channels)
  assert.equal(first.channels.length, 1)
  assert.equal(first.channels[0].summary[0].text, 'Report 0')
  assert.equal(first.channels[0].summary[1].text, 'Report 14')
  const ref = first.channels[0].summary[1].ref
  assert.deepEqual(db.readChannels('local/other', {}), { unavailable: true })
  for (const args of [
    { channel: '@Jo' },
    { channel: 'general', ref },
    { ref, query: 'report' },
    { offset: -1 },
    { message: 'send something' },
    { project: 'local/other' },
  ])
    assert.deepEqual(read(args), { unavailable: true })
  assert.deepEqual(read({ query: 'sentinel' }), { messages: [] })
  const recent = read({ channel: '#engineering' })
  assert.ok(recent.messages)
  assert.equal(recent.messages.length, 5)
  assert.equal(recent.next, 5)
  const page = read({ query: 'REPORT', offset: recent.next })
  assert.ok(page.messages)
  assert.equal(page.messages[0].text, 'Report 9')
  const around = read({ ref })
  assert.ok(around.messages)
  assert.deepEqual(
    around.messages.map((row) => row.text),
    ['Report 12', 'Report 13', 'Report 14'],
  )
  db.save({ key: 'team', value: [post(14, 'Revised result')] })
  assert.deepEqual(read({ ref }), { unavailable: true })
  assert.match(JSON.stringify(read({})), /Revised result/)
  db.save({ key: 'team', value: [] })
  assert.deepEqual(read({ channel: 'engineering' }), { messages: [] })
})
test('only verified public answers and published issue findings, cached across agents', () => {
  const rows = [
    post(1, 'Question'),
    post(2, 'Verified answer', { id: 'discussion-p1-job', task: 1, parent: 'p1', author: 'Sam' }),
  ]
  const task: LocalState['tasks'][number] = {
    title: 'Reply',
    branch: 'main',
    seconds: 1,
    stage: 'Done',
    agent: 'Codex',
    id: 1,
    repo: project,
    source: 'Codex',
    job: 'job',
    profile: 'Sam',
    outcome: 'completed',
    access: 'read-only',
    entries: [{ kind: 'assistant', text: 'Verified answer' }],
    handoff: { discussion: 'p1', channel: 'engineering', topic: 'Question', attempt: 'attempt' },
  }
  const ticket = {
    id: 'test',
    title: 'Improve checkout',
    boardIssue: 'ISS-2',
    phase: 'building',
    worklog: [
      { seq: 1, at: 4, kind: 'finding', text: 'Checkout corrected', name: 'Sam' },
      { seq: 2, at: 5, kind: 'action', text: 'Private output', name: 'Sam' },
    ],
  } as Ticket
  let reads = 0,
    issues = 0
  const d = channelDirectory(project, {
    posts: () => {
      reads++
      return rows
    },
    tasks: () => [task],
    issues: () => {
      issues++
      return { tickets: [ticket] }
    },
  })
  assert.equal(reads, 0)
  for (let i = 0; i < 50; i++) assert.match(JSON.stringify(d.read({})), /Verified answer/)
  assert.equal(reads, 1)
  assert.equal(issues, 1)
  const answer = d.read({ query: 'Verified answer' }).messages?.[0]
  assert.ok(answer?.replyTo)
  assert.deepEqual(
    d.read({ ref: answer.ref }).messages?.map((m) => m.text),
    ['Question', 'Verified answer'],
  )
  assert.equal(d.read({ ref: answer.replyTo }).messages?.[0].text, 'Question')
  const matches = d.read({ query: 'corrected checkout' })
  assert.ok(matches.messages)
  assert.equal(matches.messages[0].channel, 'iss-2')
  assert.doesNotMatch(JSON.stringify(d.read({ channel: 'iss-2' })), /Private output/)
  ticket.worklog![0].text = 'Updated conclusion'
  d.invalidate('issues')
  assert.match(JSON.stringify(d.read({})), /Updated conclusion/)
  assert.equal(reads, 1)
  task.following = true
  d.invalidate('tasks')
  assert.doesNotMatch(JSON.stringify(d.read({})), /Verified answer/)
  task.following = false
  rows[0].localOnly = true
  d.invalidate('team')
  assert.doesNotMatch(JSON.stringify(d.read({})), /Verified answer|Question/)
})
test('directory pages have a bounded cost even in a noisy project', () => {
  const posts = Array.from({ length: 5000 }, (_, i) =>
    post(i, 'x'.repeat(1500), { channel: 'channel-' + (i % 30) }),
  )
  const d = channelDirectory(project, {
    posts: () => posts,
    tasks: () => [],
    issues: () => ({ tickets: [] }),
  })
  const page = d.read({})
  assert.ok(page.channels)
  assert.equal(page.channels.length, 6)
  assert.equal(page.next, 6)
  assert.ok(JSON.stringify(page).length < 3000)
  assert.ok(JSON.stringify(d.read({ channel: 'channel-1' })).length < 6000)
})

test('an older decision remains discoverable and a long source can be read on demand', () => {
  const text = 'We agreed to keep the original name. ' + 'x'.repeat(1800) + ' verified finale'
  const d = channelDirectory(project, {
    posts: () => [post(1, text), post(2, 'ok'), post(3, 'thank you'), post(4, 'Thanks!')],
    tasks: () => [],
    issues: () => ({ tickets: [] }),
  })
  const directory = d.read({})
  assert.match(JSON.stringify(directory), /We agreed/)
  const search = d.read({ query: 'verified finale' })
  assert.ok(search.messages)
  const ref = search.messages[0].ref
  const start = d.read({ ref })
  assert.ok(start.messages && start.next)
  const end = d.read({ ref, offset: start.next })
  assert.ok(end.messages)
  assert.equal(start.messages[0].text + end.messages[0].text, text)
  assert.equal(end.messages.length, 1)
})

test('short answers follow their verified source across busy threads and stale quotes lose their link', () => {
  const topic = post(1, 'Cart behavior')
  const question = post(2, 'Keep the empty cart?', { parent: topic.id })
  const { id, created, author, body } = question
  const yes = post(30, 'Yes please', { parent: topic.id, quoted: { id, created, author, body } })
  const rows = [
    yes,
    ...Array.from({ length: 22 }, (_, i) => post(i + 3, 'Unrelated traffic')),
    question,
    topic,
  ]
  const d = channelDirectory(project, {
    posts: () => rows,
    tasks: () => [],
    issues: () => ({ tickets: [] }),
  })
  const answer = d.read({ query: 'Yes please' }).messages?.[0]
  assert.ok(answer?.replyTo)
  for (const ref of [answer.ref, answer.replyTo]) {
    assert.deepEqual(
      d.read({ ref }).messages?.map((m) => m.text),
      [topic.body, question.body, yes.body],
    )
  }
  question.body = 'Delete the cart?'
  d.invalidate('team')
  assert.deepEqual(d.read({ ref: answer.ref }), { unavailable: true })
  assert.deepEqual(d.read({ query: 'Yes please' }), { messages: [] })
  assert.doesNotMatch(JSON.stringify(d.read({})), /Keep the empty cart/)
})

test('issue room references carry only valid public exchanges and the latest four direct replies', () => {
  const ticket = {
    id: 't',
    boardIssue: 'ISS-8',
    title: 'Delivery options',
    phase: 'building',
    worklog: [
      {
        seq: 1,
        at: 1,
        kind: 'finding',
        agent: 'qa',
        name: 'Uma',
        text: 'Check the selected pipeline',
      },
      { seq: 2, at: 2, kind: 'action', agent: 'qa', name: 'Uma', text: 'private output' },
      {
        seq: 3,
        at: 3,
        kind: 'reply',
        agent: 'eng',
        name: 'Ben',
        text: 'invalid reply',
        replyTo: 2,
      },
      ...Array.from({ length: 9 }, (_, i) => ({
        seq: i + 4,
        at: i + 4,
        kind: 'reply',
        agent: 'eng',
        name: 'Ben',
        text: 'Result ' + i,
        replyTo: 1,
      })),
    ],
  } as Ticket
  const d = channelDirectory(project, {
    posts: () => [],
    tasks: () => [],
    issues: () => ({ tickets: [ticket] }),
  })
  const result = d.read({ channel: 'iss-8', query: 'Result 8' }).messages?.[0]
  assert.ok(result?.replyTo)
  assert.deepEqual(
    d.read({ ref: result.ref }).messages?.map((m) => m.text),
    ['Check the selected pipeline', 'Result 8'],
  )
  assert.deepEqual(
    d.read({ ref: result.replyTo }).messages?.map((m) => m.text),
    ['Check the selected pipeline', 'Result 5', 'Result 6', 'Result 7', 'Result 8'],
  )
  assert.deepEqual(d.read({ query: 'invalid reply' }), { messages: [] })
  ticket.worklog!.shift()
  d.invalidate('issues')
  assert.deepEqual(d.read({ ref: result.ref }), { unavailable: true })
})
