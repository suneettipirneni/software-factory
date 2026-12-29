import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { openStore } from '../server/storage.ts'
import { detachThreads } from '../server/db/backupFile.ts'
import { assertApprovalChanges } from '../shared/approval.ts'
import type { LocalState } from '../shared/contracts.ts'

type Row = LocalState['tasks'][number]
type Store = ReturnType<typeof openStore>
function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-owner-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  return dir
}
function launch(source: number) {
  return {
    origin: { source, repo: 'web', reporter: 'Builder' },
    access: 'read-only' as const,
    effort: 'medium' as const,
    prompt: 'Verify',
  }
}
function save(db: Store, rows: Row[]) {
  assert.equal(
    db.compareAndSave({ key: 'tasks', value: rows }, db.revision('tasks')).phase,
    'saved',
  )
}
function finish(db: Store, job: string) {
  db.append(job, 0, '{"type":"turn.completed"}', 'thread', 'completed')
  const rows = db
    .snapshot()
    .tasks!.map((row): Row =>
      row.job === job ? { ...row, following: false, stage: 'Review', outcome: 'completed' } : row,
    )
  save(db, rows)
  return rows.find((row) => row.job === job)!
}
function approve(db: Store, row: Row) {
  assertApprovalChanges(
    [row],
    [
      {
        ...row,
        stage: 'Done',
        decision: 'Approved',
        evidence: 'Verified',
        acceptance: [{ text: 'Done', done: true }],
      },
    ],
    db,
  )
}
test('admission survives acknowledgement, deletion, relabel attempts, restart and thread detachment', (t) => {
  const file = join(temp(t), 'factory.sqlite')
  let db = openStore('.', file)
  t.after(() => db.close())
  db.start('a', 'read-only', launch(1))
  const original = finish(db, 'a')
  approve(db, original)
  assert.throws(() => save(db, [{ ...original, job: undefined }]), /detach/)
  assert.throws(() => save(db, [{ ...original, job: 'unknown' }]), /unknown job/)
  save(db, [])
  db.close()
  detachThreads(file)
  db = openStore('.', file)
  assert.equal(db.find('a')?.thread, null)
  for (const patch of [
    { id: 2 },
    { source: 'Demo' as const },
    { repo: 'elsewhere' },
    { side: true },
    { report: 'other' },
    { goal: 'wrong' },
  ]) {
    const forged = { ...original, ...patch }
    assert.throws(() => save(db, [forged]), /session|checkpoint/)
  }
  assert.throws(() => approve(db, { ...original, id: 3 }), /saved session/)
  save(db, [original])
  approve(db, original)
})

test('resume supersedes only the exact predecessor and a failed start rolls back both bindings', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  db.start('first', 'read-only', launch(2))
  const first = finish(db, 'first')
  db.start('taken', 'read-only')
  const resume = { ...launch(2), id: 'first' }
  assert.throws(() => db.start('taken', 'read-only', resume))
  assert.equal(db.find('first')!.owner?.supersededBy, undefined)
  assert.throws(
    () => db.start('bypass', 'read-only', { ...resume, origin: undefined }),
    /original session/,
  )
  db.start('second', 'read-only', resume)
  assert.equal(db.find('first')!.owner?.supersededBy, 'second')
  assert.throws(() => approve(db, first), /saved session/)
  const second = finish(db, 'second')
  assert.throws(() => save(db, [first]), /saved session/)
  approve(db, second)
  db.start('retry', 'read-only', launch(3))
  const retry = finish(db, 'retry')
  assert.throws(() => save(db, [{ ...retry, job: 'second' }]), /saved session/)
  approve(db, retry)
})

test('side chat parent and read-only purpose survive a followup and cannot become a delivery', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const side = { ...launch(4), side: true, session: { title: 'Question', parent: 1 } }
  db.start('side', 'read-only', side)
  const first = finish(db, 'side')
  assert.throws(
    () => db.start('wrong', 'read-only', { ...side, id: 'side', side: false }),
    /chat type/,
  )
  db.start('follow', 'read-only', { ...side, id: 'side' })
  const row = finish(db, 'follow')
  assert.equal(row.parent, first.parent)
  assert.throws(() => save(db, [{ ...row, parent: 2 }]), /saved session/)
  assert.throws(() => save(db, [{ ...row, side: false }]), /saved session/)
  assert.throws(() => approve(db, { ...row, side: false }), /saved session/)
})

test('ownership migration preserves legacy history once, rejects ambiguous jobs and honors active admissions', (t) => {
  const dir = temp(t)
  const file = join(dir, 'legacy.sqlite')
  const prior = join(dir, 'migrations')
  mkdirSync(prior)
  const source = 'server/db/migrations'
  for (const name of readdirSync(source).filter((name) => name < '20261229064833')) {
    mkdirSync(join(prior, name))
    copyFileSync(join(source, name, 'migration.sql'), join(prior, name, 'migration.sql'))
  }
  openStore('.', file, prior).close()
  const raw = new DatabaseSync(file)
  const legacy = (id: number, job: string): Row => ({
    id,
    job,
    repo: 'web',
    title: 'legacy',
    branch: 'main',
    stage: 'Review',
    agent: 'Codex',
    source: 'Codex',
    outcome: 'completed',
    seconds: 0,
    entries: [],
  })
  const rows = [
    legacy(1, 'old'),
    legacy(2, 'duplicate'),
    legacy(3, 'duplicate'),
    legacy(4, 'previous'),
    { ...legacy(5, 'question'), side: true, parent: 1 },
  ]
  try {
    for (const job of [
      'old',
      'duplicate',
      'previous',
      'pending',
      'question',
      'checkpoint',
      'unclaimed',
    ]) {
      raw
        .prepare("INSERT INTO jobs(id,access,outcome,started) VALUES(?,'read-only','completed',1)")
        .run(job)
      raw
        .prepare('INSERT INTO events(job,seq,body) VALUES(?,0,?)')
        .run(job, '{"type":"turn.completed"}')
    }
    raw.prepare("INSERT INTO state VALUES('tasks',?)").run(JSON.stringify(rows))
    raw.prepare("INSERT INTO state VALUES('projects',?)").run(JSON.stringify(['unrelated']))
    raw
      .prepare("INSERT INTO session_admissions VALUES(4,'pending',?)")
      .run(JSON.stringify(legacy(4, 'pending')))
    raw
      .prepare("INSERT INTO goals VALUES('goal',?)")
      .run(JSON.stringify({ id: 'goal', repo: 'web', steps: [{ id: 7, job: 'checkpoint' }] }))
  } finally {
    raw.close()
  }
  let db = openStore('.', file)
  t.after(() => db.close())
  assert.deepEqual(db.find('checkpoint')?.owner, { kind: 'goal', goal: 'goal', repo: 'web', id: 7 })
  assert.equal(db.find('previous')?.owner?.supersededBy, 'pending')
  assert.equal(db.find('pending')?.owner?.id, 4)
  assert.equal(db.find('question')?.owner?.kind, 'side')
  assert.equal(db.find('duplicate')?.owner, null)
  assert.throws(() => approve(db, rows[1]), /saved session/)
  approve(db, rows[0])
  save(
    db,
    db.snapshot().tasks!.map((row) => ({ ...row, pinned: true })),
  )
  assert.throws(() => save(db, [legacy(8, 'unclaimed')]), /saved session/)
  db.close()
  db = openStore('.', file)
  assert.equal(db.find('unclaimed')?.owner, null)
  assert.equal(db.find('duplicate')?.owner, null)
  assert.equal(db.snapshot().tasks!.find((row) => row.id === 4)?.job, 'pending')
})

test('queued retry retains its own session, original report and required deliveries', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const parent: Row = {
    id: 8,
    repo: 'web',
    report: 'group',
    title: 'Parent',
    branch: 'main',
    agent: 'Codex',
    source: 'Local',
    stage: 'Queued',
    seconds: 0,
    entries: [],
  }
  const retry = { ...parent, id: 10, replaces: 9, requires: [8] }
  save(db, [parent, retry])
  db.start('replacement', 'read-only', { ...launch(10), queueId: 10 })
  const delivery = finish(db, 'replacement')
  assert.equal(delivery.replaces, 9)
  assert.throws(() => save(db, [parent, { ...delivery, replaces: 5 }]), /saved session/)
  assert.throws(() => save(db, [parent, { ...delivery, requires: [] }]), /Prerequisites changed/)
  assert.throws(() => save(db, [parent, { ...delivery, id: 9 }]), /saved session/)
  assert.throws(
    () =>
      save(db, [
        { ...parent, report: 'fake' },
        { ...delivery, report: 'fake' },
      ]),
    /saved session/,
  )
  save(db, [parent, { ...delivery, title: 'New title' }])
})
