import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { supervisor } from '../server/codex/supervisor.ts'
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { openStore } from '../server/storage.ts'
import { launchDigest } from '../server/db/admissions.ts'
import { revisionOf } from '../server/revisions.ts'
import type { LocalState } from '../shared/contracts.ts'
import type { Delegation } from '../shared/delegation.ts'

type Row = LocalState['tasks'][number]
const root = {
  repo: 'web',
  channel: 'engineering',
  id: crypto.randomUUID(),
  created: 123,
  author: 'You',
  body: 'Look into the regression.',
}
const reply = {
  ...root,
  id: crypto.randomUUID(),
  parent: root.id,
  created: 124,
  body: 'Check the API.',
}
const origin: Delegation = {
  kind: 'post',
  repo: root.repo,
  channel: root.channel,
  root: root.id,
  selected: reply.id,
  created: reply.created,
  author: reply.author,
  excerpt: reply.body,
}
const other: Delegation = {
  ...origin,
  selected: root.id,
  created: root.created,
  excerpt: root.body,
}
const session = { title: 'Audit', instructions: 'Check the handler.', delegation: origin }
const launch = {
  origin: { source: 147, repo: root.repo, reporter: 'Tester' },
  session,
  prompt: session.instructions,
  effort: 'medium' as const,
  access: 'read-only' as const,
}
const queue: Row = {
  ...session,
  id: 147,
  repo: root.repo,
  branch: 'main',
  stage: 'Queued',
  agent: 'Codex',
  source: 'Local',
  seconds: 0,
  dispatchId: crypto.randomUUID(),
  entries: [{ kind: 'user', text: launch.prompt }],
}

function fixture(t: TestContext) {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  db.save({ key: 'team', value: [root, reply] })
  const snapshot = () => db.snapshot().tasks![0]
  const save = (...value: Row[]) =>
    db.compareAndSave({ key: 'tasks', value }, db.revision('tasks')).phase
  function reject(row: Row) {
    const before = db.snapshot().tasks
    assert.equal(save(row), 'conflict')
    assert.throws(() => db.save({ key: 'tasks', value: [row] }))
    assert.deepEqual(db.snapshot().tasks, before)
  }
  return { db, snapshot, save, reject }
}

test('post attribution survives lost acknowledgement, edits, removal and reimport', (t) => {
  const { db, snapshot, save, reject } = fixture(t)
  db.start('first', launch.access, launch)
  const row = snapshot()
  assert.deepEqual(row.delegation, origin)
  const invalid = [
    { ...row, delegation: undefined },
    { ...row, delegation: other },
    { ...row, delegation: { ...origin, excerpt: 'Different' } },
    { ...row, handoff: {} },
    { ...row, side: true },
    { ...row, goal: 'goal' },
  ]
  for (const changed of invalid) reject(changed)
  assert.equal(save({ ...row, instructions: 'Revised draft' }), 'saved')
  for (const changed of invalid) reject(changed)
  assert.equal(save(), 'saved')
  for (const changed of invalid) assert.equal(save(changed), 'conflict')
  const { kind, ...rest } = origin
  assert.equal(save({ ...row, delegation: { ...rest, kind } }), 'saved')
  assert.deepEqual(snapshot().delegation, origin)
})

test('resume uses durable origin despite missing or spoofed incoming attribution', (t) => {
  const { db, snapshot, save, reject } = fixture(t)
  db.start('first', launch.access, launch)
  db.save({ key: 'team', value: [] })
  for (const [id, job, context] of [
    ['first', 'second', undefined],
    ['second', 'third', { ...session, delegation: other }],
  ] as const) {
    db.append(id, 0, '{"type":"turn.completed"}', 'thread', 'completed')
    assert.equal(save(snapshot()), 'saved')
    db.start(job, launch.access, { ...launch, id, prompt: 'Continue', session: context })
    const next = snapshot()
    assert.deepEqual(next.delegation, origin)
    assert.equal(next.entries.at(-1)?.text, 'Continue')
    reject({ ...next, delegation: other })
  }
})

test('queue permits instruction edits and guards attribution on save, dispatch and retry', (t) => {
  const { db, snapshot, save, reject } = fixture(t)
  assert.equal(save(queue), 'saved')
  const queued = { ...launch, queueId: queue.id }
  for (const delegation of [undefined, other]) {
    reject({ ...queue, delegation })
    assert.throws(() =>
      db.start('attempt', launch.access, { ...queued, session: { ...session, delegation } }),
    )
    assert.equal(db.find('attempt'), undefined)
  }
  assert.equal(save({ ...queue, instructions: 'Changed before launch' }), 'saved')
  db.start('attempt', launch.access, {
    ...queued,
    session: { ...session, instructions: 'At launch' },
    prompt: 'At launch',
  })
  const row = snapshot()
  assert.equal(row.instructions, 'At launch')
  assert.deepEqual(row.delegation, origin)
  assert.equal(save(row), 'saved')
  const retry = { ...queue, id: 148, dispatchId: crypto.randomUUID(), replaces: row.id }
  assert.equal(save(row, { ...retry, delegation: undefined }), 'conflict')
  assert.equal(save(row, { ...retry, delegation: other }), 'conflict')
  assert.equal(save(row, retry), 'saved')
  db.start('retry', launch.access, {
    ...queued,
    origin: { ...launch.origin, source: 148 },
    queueId: 148,
  })
  assert.deepEqual(snapshot().delegation, origin)
})

test('queued creation time survives live admission, lost acknowledgement and follow-up', (t) => {
  const { db, save, snapshot } = fixture(t)
  const createdAt = 7654
  assert.equal(save({ ...queue, createdAt }), 'saved')
  db.start('first', launch.access, { ...launch, queueId: queue.id })
  const live = snapshot()
  assert.equal(live.createdAt, createdAt)
  assert.notEqual(live.startedAt, createdAt)
  assert.equal(save(live), 'saved')
  db.append('first', 0, '{"type":"turn.completed"}', 'thread', 'completed')
  db.start('second', launch.access, {
    ...launch,
    id: 'first',
    session: undefined,
    prompt: 'Check again',
  })
  assert.equal(snapshot().createdAt, createdAt)
  assert.deepEqual(snapshot().delegation, origin)
})

test('plain queue and legacy evidence cannot acquire a delegation', (t) => {
  const { db, save, snapshot, reject } = fixture(t)
  assert.equal(save({ ...queue, delegation: undefined }), 'saved')
  reject(queue)
  assert.throws(() => db.start('first', launch.access, { ...launch, queueId: queue.id }))
  db.start('first', launch.access, { ...launch, queueId: queue.id, session: undefined })
  const row = snapshot()
  assert.equal(launchDigest(row), revisionOf([[], [], 1, [[0, launch.prompt]]]))
  assert.equal(save(row), 'saved')
  reject({ ...row, delegation: origin })
})

test('direct and queued local simulations retain attribution through completion', (t) => {
  const { save, reject } = fixture(t)
  const direct = { ...queue, id: 148, dispatchId: undefined, stage: 'Planning' as const }
  assert.equal(save(queue, direct), 'saved')
  for (const stage of ['Planning', 'Building', 'Testing', 'Review', 'Done'] as const) {
    const started = { ...queue, stage, dispatchId: undefined, instructions: 'Edited ' + stage }
    assert.equal(save(started, { ...direct, stage }), 'saved')
    reject({ ...started, delegation: undefined })
    reject({ ...started, delegation: other })
  }
  reject(queue)
})

test('incompatible sessions, foreign scope, and fabricated jobs are rejected', (t) => {
  const { db, save } = fixture(t)
  for (const row of [
    { ...queue, side: true },
    { ...queue, goal: 'goal' },
    { ...queue, handoff: {} },
    { ...queue, repo: 'another' },
    { ...queue, source: 'Codex' as const, stage: 'Planning' as const, job: 'made-up' },
  ]) {
    assert.equal(save(row), 'conflict')
  }
  assert.throws(() => db.start('first', launch.access, { ...launch, side: true }))
  assert.throws(() =>
    db.start('first', launch.access, { ...launch, origin: { ...launch.origin, repo: 'another' } }),
  )
  assert.equal(db.find('first'), undefined)
})

test('fresh post launches require a matching source but activity history survives missing feed rows', (t) => {
  const { db, snapshot, save, reject } = fixture(t)
  db.save({ key: 'team', value: [root, { ...reply, body: 'New message' }] })
  assert.throws(() => db.start('first', launch.access, launch), /Team message changed/)
  assert.equal(db.find('first'), undefined)
  db.save({ key: 'team', value: [] })
  const activity: Delegation = { ...origin, kind: 'activity', task: 12 }
  db.start('first', launch.access, { ...launch, session: { ...session, delegation: activity } })
  const row = snapshot()
  assert.deepEqual(row.delegation, activity)
  assert.equal(save(row), 'saved')
  reject({ ...row, delegation: { ...activity, task: 13 } })
  reject({ ...row, delegation: origin })
})

test('Team attribution cannot coexist with a pinned CI investigation or discussion turn', (t) => {
  const { db, save } = fixture(t)
  const investigation = {
    topic: {
      repo: 'acme/web',
      run: 4,
      attempt: 1,
      head: 'a'.repeat(40),
      name: 'CI',
      headBranch: 'main',
      jobs: [{ id: 4, name: 'Checks', conclusion: 'failure', omitted: 0, steps: [] }],
    },
    order: [4],
    partial: false,
  }
  const handoff = {
    discussion: root.id,
    attempt: crypto.randomUUID(),
    from: 'You',
    channel: root.channel,
    topic: root.body,
    turn: 1,
    limit: 2,
  }
  for (const extra of [{ investigation }, { handoff }]) {
    assert.equal(save({ ...queue, ...extra }), 'conflict')
    assert.throws(
      () => db.start('first', launch.access, { ...launch, session: { ...session, ...extra } }),
      /delegation/,
    )
  }
  assert.equal(db.find('first'), undefined)
})

test('Team handoffs keep a local journal without a Codex resume handle across restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-ephemeral-'))
  const file = join(dir, 'journal.sqlite')
  let db = openStore(dir, file)
  const runner = supervisor(dir, resolve('tests/fixtures/codex'), db)
  t.after(() => {
    runner.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const id = crypto.randomUUID()
  const request = {
    ...launch,
    prompt: 'Verify harness policy',
    requestId: id,
    session: {
      title: 'Team reply',
      handoff: {
        discussion: root.id,
        attempt: crypto.randomUUID(),
        from: 'You',
        channel: root.channel,
        topic: root.body,
        turn: 1,
        limit: 2,
      },
    },
  }
  const job = runner.start(request, id, request)
  while (!job.done) await once(job.updates, 'update')
  assert.equal(job.outcome, 'completed')
  assert.equal(job.thread, undefined)
  runner.close()
  db.close()
  db = openStore(dir, file)
  assert.ok(!db.find(id)?.thread)
  const events = db.events(id).map((line) => JSON.parse(line))
  assert.equal(events[0].ephemeral, true)
  assert.equal(events[0].thread_id, undefined)
  assert.ok(events.some((event) => event.type === 'team.update'))
})

test('resume preserves the exact previous Team answer through lost acknowledgement and reimport', (t) => {
  const { db, snapshot, save, reject } = fixture(t)
  const job = crypto.randomUUID()
  db.start(job, launch.access, launch)
  db.append(job, 0, '{"type":"turn.completed"}', 'thread', 'completed')
  const update = {
    job,
    id: crypto.randomUUID(),
    repo: root.repo,
    author: 'Tester',
    source: 147,
    kind: 'finding' as const,
    body: 'Found it.',
    created: 140,
  }
  const initial = snapshot()
  const completed: Row = {
    ...initial,
    following: false,
    outcome: 'completed',
    entries: [
      ...initial.entries,
      { kind: 'status', text: update.body, teamUpdate: update },
      { kind: 'assistant', text: 'Original answer.' },
    ],
  }
  assert.equal(save(completed), 'saved')
  db.start(crypto.randomUUID(), launch.access, { ...launch, id: job, prompt: 'Try again' })
  const resumed = snapshot()
  const pin = resumed.entries.at(-1)?.previousResult
  assert.deepEqual(pin, { job, note: update.id, noteIndex: 1, index: 2 })
  const rewrite = (i: number, patch: Partial<Row['entries'][number]>) => ({
    ...resumed,
    entries: resumed.entries.map((e, j) => (i === j ? { ...e, ...patch } : e)),
  })
  reject(rewrite(3, { previousResult: undefined }))
  assert.equal(save(resumed), 'saved')
  reject(rewrite(2, { text: 'Replacement answer.' }))
  reject(rewrite(1, { teamUpdate: { ...update, author: 'Someone else' } }))
  reject(rewrite(1, { teamUpdate: { ...update, body: 'A different finding' } }))
  reject(rewrite(2, { streaming: true }))
  assert.equal(save(), 'saved')
  reject(rewrite(2, { text: 'Replacement answer.' }))
  assert.equal(save(resumed), 'saved')
})

test('a standalone answer cannot change author, job, time or text on resume', (t) => {
  const { db, snapshot, save, reject } = fixture(t)
  const job = crypto.randomUUID()
  db.start(job, launch.access, launch)
  db.append(job, 0, '{"type":"turn.completed"}', 'thread', 'completed')
  const initial = snapshot()
  assert.equal(
    save({
      ...initial,
      following: false,
      outcome: 'completed',
      entries: [
        ...initial.entries,
        { kind: 'assistant', text: 'All checks passed.', time: new Date(12345).toISOString() },
      ],
    }),
    'saved',
  )
  db.start(crypto.randomUUID(), launch.access, { ...launch, id: job, prompt: 'Continue' })
  const row = snapshot()
  const pin = { job, index: 1, created: 12345, author: 'Tester' }
  assert.deepEqual(row.entries[2].previousResult, pin)
  const rewrite = (previousResult: Row['entries'][number]['previousResult']) => ({
    ...row,
    entries: [...row.entries.slice(0, 2), { ...row.entries[2], previousResult }],
  })
  reject(rewrite(undefined))
  assert.equal(save(row), 'saved')
  for (const patch of [
    { author: 'Fake' },
    { created: 987 },
    { job: crypto.randomUUID() },
    { index: 0 },
  ])
    reject(rewrite({ ...pin, ...patch }))
  assert.equal(save(), 'saved')
  reject({
    ...row,
    entries: row.entries.map((e, i) => (i === 1 ? { ...e, text: 'Rewritten.' } : e)),
  })
  assert.equal(save(row), 'saved')
})
