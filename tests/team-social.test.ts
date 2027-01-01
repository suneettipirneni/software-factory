import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { briefing, results } from '../server/codex/loop.ts'
import { publisher } from '../server/codex/team.ts'
import { replyTargets } from '../server/codex/teamContext.ts'
import type { Goal, Step } from '../shared/loops.ts'
import type { TeamUpdate } from '../shared/teamUpdate.ts'
import type { Task } from '../src/tasks/types.ts'
import { buildFeed } from '../src/team/feed.ts'
import { projectChat } from '../src/team/projectChat.ts'

function goal(): Goal {
  return {
    id: randomUUID(),
    repo: 'ledger',
    title: 'Refunds',
    instructions: 'Check refunds',
    checks: ['No double refunds'],
    cycle: 1,
    budget: 2,
    started: 1,
    next: 'Builder',
    status: 'running',
    steps: [],
    feedback: [],
    note: '',
    write: false,
  }
}

function assignment(g: Goal, id: number, agent: string) {
  const targets: string[] = []
  const step: Step = {
    id,
    agent,
    job: randomUUID(),
    started: id,
    role: g.next,
    prompt: briefing(g, targets),
    cycle: g.cycle,
    files: [],
    commands: [],
    failed: 0,
  }
  const journal: TeamUpdate[] = []
  const send = publisher(
    { source: id, reporter: agent, repo: g.repo },
    step.job,
    (update) => !!journal.push(update),
    replyTargets(g, targets, agent),
  )
  function finish() {
    const events = journal.map((update) => JSON.stringify({ type: 'team.update', update }))
    results({ outcome: 'completed', events: [...events, ...events] }, step, g.repo, g)
    g.steps.push(step)
    assert.deepEqual(step.teamUpdates ?? [], journal)
  }
  return { step, send, finish, journal }
}

function finding(g: Goal) {
  const first = assignment(g, 1, 'Lee')
  assert.ok(first.send('a', { kind: 'finding', body: 'A retry refunds twice.' }).success)
  first.finish()
  g.next = 'Tester'
  return first.journal[0].id
}

const reaction = { kind: 'reaction', body: '👍' }
const social = { kind: 'social', body: 'Good catch on the retry!' }

test('distinct teammates can respond to one finding across journal replay and feed reorder', () => {
  const g = goal()
  const replyTo = finding(g)
  const a = assignment(g, 2, 'Jo')
  const b = assignment(g, 3, 'Ari')
  for (const [turn, input] of [
    [a, reaction],
    [b, social],
  ] as const) {
    assert.ok(turn.step.prompt.includes(replyTo))
    assert.ok(turn.send('reply', { ...input, replyTo }).success)
    assert.ok(turn.send('retry', { ...input, replyTo }).success)
    assert.equal(turn.journal.length, 1)
  }
  b.finish()
  a.finish()
  const tasks = g.steps.map((step): Task => ({
    id: step.id,
    goal: g.id,
    repo: g.repo,
    job: step.job,
    profile: step.agent,
    agent: 'Codex',
    source: 'Codex',
    branch: 'main',
    stage: 'Done',
    seconds: 1,
    title: g.title,
    outcome: 'completed',
    entries: step.teamUpdates!.map((teamUpdate) => ({
      kind: 'status',
      text: teamUpdate.body,
      teamUpdate,
    })),
  }))
  for (const order of [tasks, tasks.toReversed(), tasks.map((t) => ({ ...t, entries: [] }))]) {
    const rows = buildFeed(g.repo, [], order, [structuredClone(g)])
    const chat = projectChat(g.repo, rows)
    const parent = rows.find((p) => p.id === 'team-update-' + replyTo)
    assert.ok(parent)
    assert.deepEqual(parent.reactions, [{ author: 'Jo', body: reaction.body }])
    assert.deepEqual(
      chat.answers.get(parent)?.map((p) => [p.author, p.body]),
      [['Ari', social.body]],
    )
    assert.equal(projectChat('elsewhere', rows).quotes.size, 0)
  }
  const next = assignment(g, 4, 'Sam')
  for (const turn of [a, b]) {
    const id = turn.journal[0].id
    assert.ok(!next.step.prompt.includes(id))
    assert.equal(next.send(id, { ...reaction, replyTo: id }).success, false)
  }
  next.finish()
  assert.deepEqual(next.journal, [])
})

test('an eligible teammate can stay silent without changing a previous exchange', () => {
  const g = goal()
  const replyTo = finding(g)
  const turn = assignment(g, 2, 'Jo')
  assert.ok(turn.step.prompt.includes(replyTo))
  const before = structuredClone(g.steps[0])
  turn.finish()
  assert.deepEqual(g.steps[0], before)
  assert.equal(turn.step.teamUpdates, undefined)
  assert.equal(turn.step.summary, undefined)
  assert.equal(turn.step.verification?.state, 'missing')
})

test('recovery suppresses repeated acknowledgments but allows a correction with new evidence', () => {
  const g = goal()
  const replyTo = finding(g)
  const first = assignment(g, 2, 'Jo')
  assert.ok(first.send('a', { ...reaction, replyTo }).success)
  first.finish()
  const restored = structuredClone(g)
  const retry = assignment(restored, 3, 'Jo')
  assert.equal(retry.send('b', { ...social, replyTo }).success, false)
  const correction = { kind: 'finding', body: 'Only concurrent retries refund twice.', replyTo }
  assert.ok(retry.send('c', correction).success)
  retry.finish()
  const resumed = assignment(restored, 4, 'Jo')
  assert.ok(resumed.send('delayed', correction).success)
  assert.equal(resumed.journal.length, 0)
  assert.ok(resumed.send('new', { ...correction, body: 'A third tap is also affected.' }).success)
  assert.deepEqual(
    retry.journal.map((note) => note.body),
    [correction.body],
  )
})

test('unassigned, stale, self, foreign or malformed responses preserve work capacity', () => {
  const g = goal()
  const replyTo = finding(g)
  for (const turn of [
    assignment(g, 2, 'Lee'),
    assignment(goal(), 3, 'Ari'),
    assignment({ ...g, repo: 'elsewhere' }, 4, 'Jo'),
    assignment({ ...g, cycle: 3 }, 5, 'Jo'),
  ]) {
    assert.equal(turn.send('a', { ...social, replyTo }).success, false)
    assert.deepEqual(turn.journal, [])
  }
  const turn = assignment(g, 6, 'Jo')
  for (const invalid of [
    reaction,
    social,
    { ...reaction, replyTo, body: 'yes' },
    { ...reaction, replyTo, body: '👍👍' },
    { ...social, replyTo, body: 'x'.repeat(161) },
    { ...social, replyTo, author: 'Lee' },
  ])
    assert.equal(turn.send(randomUUID(), invalid).success, false)
  assert.deepEqual(turn.journal, [])
  assert.ok(turn.send('a', { ...social, replyTo }).success)
  assert.equal(turn.send('b', { ...reaction, replyTo }).success, false)
  assert.equal(turn.send('a', { ...social, body: 'Changed', replyTo }).success, false)
  for (let i = 0; i < 4; i++)
    assert.equal(turn.send('work-' + i, { kind: 'progress', body: 'Case ' + i }).success, true)
  assert.ok(turn.send('retry', { ...social, replyTo }).success)
  turn.finish()
})

test('a blocker stays unanswered and last when a lightweight response arrives late', () => {
  const g = goal()
  const replyTo = finding(g)
  const turn = assignment(g, 2, 'Jo')
  assert.ok(turn.send('question', { kind: 'blocker', body: 'Which refund policy?' }).success)
  for (const input of [reaction, social])
    assert.equal(turn.send(input.kind, { ...input, replyTo }).success, false)
  turn.finish()
  assert.deepEqual(
    turn.journal.map((n) => n.kind),
    ['blocker'],
  )
})

import { openStore } from '../server/storage.ts'
import { discussionParents } from '../server/codex/teamContext.ts'
import { discussionTarget } from '../shared/teamUpdate.ts'
import { startRequest } from '../shared/contracts.ts'

test('Team handoffs offer only journaled notes from the preceding speaker in this room', (t) => {
  const store = openStore(process.cwd(), ':memory:')
  t.after(() => store.close())
  const handoff = {
    channel: 'engineering',
    discussion: 'topic',
    topic: 'Double tap',
    turn: 1,
    limit: 3,
    attempt: 'first',
    from: 'You',
  }
  const input = startRequest.parse({
    access: 'read-only',
    effort: 'medium',
    prompt: 'Check mobile',
    requestId: randomUUID(),
    origin: { repo: 'app', reporter: 'Maya', source: 11 },
    session: { title: 'Mobile', handoff },
  })
  const job = randomUUID()
  store.start(job, 'read-only', input)
  const note: TeamUpdate = {
    kind: 'finding',
    body: 'Double tap adds two items.',
    id: randomUUID(),
    job,
    source: 11,
    repo: 'app',
    author: 'Maya',
    created: 1,
  }
  store.append(
    job,
    0,
    JSON.stringify({ type: 'team.update', update: note }),
    undefined,
    'completed',
  )
  const next = {
    ...input,
    origin: { repo: 'app', reporter: 'Jamie', source: 12 },
    prompt: discussionTarget(note),
    session: {
      title: 'Mobile',
      handoff: { ...handoff, turn: 2, previous: 11, from: 'Maya', attempt: 'second' },
    },
  }
  const send = publisher(next.origin, randomUUID(), () => true, discussionParents(next, store))
  assert.ok(send('thanks', { kind: 'social', replyTo: note.id, body: 'Nice catch, Maya.' }).success)
  assert.deepEqual(discussionParents({ ...next, prompt: 'Nothing' }, store)?.work, [])
  next.session.handoff.channel = 'product'
  assert.equal(discussionParents(next, store), undefined)
})

test('separate findings can each receive a reaction during one turn without consuming work capacity', () => {
  const g = goal()
  const author = assignment(g, 1, 'Lee')
  for (const body of ['First observation', 'Second observation'])
    assert.ok(author.send(body, { kind: 'finding', body }).success)
  author.finish()
  g.next = 'Tester'
  const turn = assignment(g, 2, 'Jo')
  for (const { id } of author.journal)
    assert.ok(turn.send(id, { ...reaction, replyTo: id }).success)
  for (let i = 0; i < 6; i++)
    assert.ok(turn.send('work-' + i, { kind: 'progress', body: 'Case ' + i }).success)
  turn.finish()
  assert.equal(turn.journal.length, 8)
})
