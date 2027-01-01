import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publisher } from '../server/codex/team.ts'
import { teamUpdate, type TeamUpdate } from '../shared/teamUpdate.ts'
import { replyPost } from '../src/team/recovery.ts'
import { proposePair, turnRequest } from '../src/team/discussion.ts'
import type { Task } from '../src/tasks/types.ts'

const origin = { repo: 'ledger', source: 105, reporter: 'Ada' }
const job = crypto.randomUUID()
const input = { kind: 'finding', body: 'Tax omitted from refunds.' }
const note = teamUpdate.parse({
  ...input,
  id: crypto.randomUUID(),
  job,
  source: 105,
  repo: origin.repo,
  created: 1,
  author: 'Ada',
})
test('publisher owns routing and identity, preserves later posts and never acknowledges failed writes', () => {
  const notes: TeamUpdate[] = []
  const post = publisher(origin, job, (value) => !!notes.push(value))
  for (const invalid of [
    { ...input, author: 'CEO' },
    { ...input, channel: 'other' },
    { ...input, body: ' ' },
    { ...input, kind: 'approve' },
    { ...input, body: 'a'.repeat(751) },
  ])
    assert.equal(post('initial', invalid).success, false)
  assert.ok(post('initial', input).success)
  assert.equal(post('initial', { ...input, body: 'replacement' }).success, false)
  assert.ok(post('retry', { ...input, body: ' Tax  omitted from refunds. ' }).success)
  assert.equal(notes.length, 1)
  assert.equal(notes[0].author, origin.reporter)
  assert.equal(notes[0].job, job)
  assert.equal(notes[0].repo, origin.repo)
  assert.equal(notes[0].source, origin.source)
  for (let i = 1; i < 5; i++) assert.ok(post('next' + i, { ...input, body: 'test ' + i }).success)
  assert.ok(post('last', input).success)
  assert.equal(notes.length, 5)
  assert.equal(notes.at(-1)?.body, 'test 4')
  let attempts = 0
  const fail = publisher(origin, job, () => {
    attempts++
    return false
  })
  assert.equal(fail('x', input).success, false)
  assert.equal(fail('x', input).success, false)
  assert.equal(attempts, 1)
})

test('only the prior successful assignment on this topic can contribute notes to a teammate', () => {
  const agents = ['Ada', 'Cole'].map((name) => ({
    id: name,
    name,
    kind: 'Agents' as const,
    body: 'inspect totals',
  }))
  const plan = proposePair(agents, 'Ada', 'Cole', '2').plan!
  const root = {
    id: 'receipt',
    repo: 'ledger',
    channel: 'billing',
    author: 'You',
    created: 1,
    body: 'Review refunds.',
  }
  const turn = { ...plan, turns: 0, root, attempt: crypto.randomUUID() }
  const entry = { kind: 'status' as const, text: input.body, teamUpdate: note }
  const previous: Task = {
    ...turnRequest(turn, []),
    id: 105,
    job,
    source: 'Codex',
    agent: 'Codex',
    stage: 'Done',
    branch: 'main',
    seconds: 0,
    outcome: 'completed',
    entries: [entry, entry, { kind: 'assistant', text: 'Review next.' }],
  }
  const post = replyPost(turn, previous)
  const next = { ...turn, turns: 1, previous: 105 }
  const instructions = turnRequest(next, [post], [previous]).prompt
  assert.equal(instructions.split(input.body).length, 2)
  assert.match(instructions, /Handoff from Ada to Cole/)
  for (const change of [
    { job: crypto.randomUUID() },
    { side: true },
    { profile: 'Else' },
    { repo: 'elsewhere' },
    { outcome: 'failed' as const },
    { base: 2 },
    { following: true },
    { entries: [{ ...entry, teamUpdate: { ...note, author: 'Other' } }] },
  ])
    assert.ok(!turnRequest(next, [post], [{ ...previous, ...change }]).prompt.includes(input.body))
  assert.ok(!turnRequest(next, [], [previous]).prompt.includes(input.body))
})

test('retries bind to the original kind and recipient even when the text is identical', () => {
  const parents = [crypto.randomUUID(), crypto.randomUUID()]
  const notes: TeamUpdate[] = []
  const post = publisher(origin, job, (value) => !!notes.push(value), parents)
  const first = { ...input, replyTo: parents[0] }
  const second = { ...input, replyTo: parents[1] }
  assert.ok(post('a', first).success)
  assert.equal(post('a', second).success, false)
  assert.equal(post('a', { ...first, kind: 'blocker' }).success, false)
  assert.ok(post('retry', first).success)
  assert.equal(post('retry', second).success, false)
  assert.ok(post('b', second).success)
  assert.ok(post('c', { ...first, kind: 'blocker' }).success)
  assert.deepEqual(
    notes.map((n) => [n.replyTo, n.kind]),
    [
      [parents[0], 'finding'],
      [parents[1], 'finding'],
      [parents[0], 'blocker'],
    ],
  )
})
