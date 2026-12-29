import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { detachThreads, inspect, snapshot } from '../server/db/backupFile.ts'
import { checkoutOwner } from '../server/db/ownership.ts'
import { revisionOf } from '../server/revisions.ts'
import { openStore } from '../server/storage.ts'
import { repairReceipt, type RepairIdentity } from '../shared/repairReceipt.ts'
import { branchTopicId } from '../shared/branchTopic.ts'
import { prepareRepair } from '../shared/repairs.ts'

function identity(): RepairIdentity {
  return {
    id: randomUUID(),
    project: 'web',
    root: 'branch-1',
    branch: 'fix/login',
    head: 'a'.repeat(40),
    digest: revisionOf(['review']),
    title: 'Repair login',
  }
}
const target = 'f'.repeat(24)
const created = { phase: 'created', target } as const
const ready = { phase: 'ready' } as const
const failed = { phase: 'failed' } as const

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-repair-'))
  const file = join(cwd, 'source.sqlite')
  const stores = new Set<ReturnType<typeof openStore>>()
  function open(path = file, migrations?: string) {
    const db = openStore(cwd, path, migrations, 'local')
    stores.add(db)
    return db
  }
  function close(db: ReturnType<typeof openStore>) {
    db.close()
    stores.delete(db)
  }
  t.after(() => {
    for (const db of stores) db.close()
    rmSync(cwd, { recursive: true, force: true })
  })
  return { cwd, file, open, close }
}

test('one reservation owns its branch and immutable request key across checkout restarts', (t) => {
  const { open, close } = fixture(t)
  const db = open()
  const input = identity()
  assert.equal(db.repair(input.id), undefined)
  const reserved = db.reserveRepair(input)
  assert.deepEqual(reserved, { ...input, phase: 'creating', updated: reserved.updated })
  assert.throws(() => db.reserveRepair(input), /reserved/)
  assert.throws(
    () => db.reserveRepair({ ...identity(), id: input.id.toUpperCase(), branch: 'other' }),
    /reserved/,
  )
  assert.throws(
    () =>
      db.reserveRepair({ ...identity(), head: 'b'.repeat(64), digest: revisionOf(['changed']) }),
    /reserved/,
  )
  close(db)
  const restored = open()
  assert.deepEqual(restored.repair(input.id), reserved)
  const child = restored.advanceRepair(input.id, 'creating', created)
  assert.deepEqual(child, { ...input, ...created, updated: child.updated })
  assert.ok(child.updated > reserved.updated)
  assert.throws(() => restored.reserveRepair(identity()), /reserved/)
  assert.throws(() => restored.advanceRepair(input.id, 'creating', failed))
  assert.throws(() =>
    restored.advanceRepair(input.id, 'creating', { ...created, target: 'b'.repeat(24) }),
  )
  assert.throws(() => restored.advanceRepair(input.id, 'created', failed))
  const completed = restored.advanceRepair(input.id, 'created', ready)
  assert.ok(completed.updated > child.updated)
  assert.deepEqual(completed, { ...child, phase: 'ready', updated: completed.updated })
  assert.throws(() => restored.advanceRepair(input.id, 'created', ready))
  assert.throws(() => restored.reserveRepair(identity()), /reserved/)
  assert.deepEqual(restored.repairs(input.project, input.root), [completed])
})

test('only failed reservations release branch names and require a fresh ID', (t) => {
  const { open } = fixture(t)
  const db = open()
  const first = db.reserveRepair(identity())
  assert.throws(() => db.advanceRepair(first.id, 'creating', ready))
  assert.throws(() => db.advanceRepair(first.id, 'created', ready))
  assert.throws(() => db.advanceRepair(randomUUID(), 'creating', failed))
  const failure = db.advanceRepair(first.id, 'creating', failed)
  assert.equal(failure.phase, 'failed')
  assert.ok(!('target' in failure))
  assert.throws(() => db.reserveRepair({ ...identity(), id: first.id }), /reserved/)
  assert.throws(() => db.advanceRepair(first.id, 'creating', created))
  const retry = db.reserveRepair(identity())
  const other = db.reserveRepair({ ...identity(), branch: 'fix/next' })
  const child = db.advanceRepair(retry.id, 'creating', created)
  assert.deepEqual(db.repairs('web', 'branch-1'), [child, other, failure])
})

test('history and uniqueness are scoped by project, thread and checkout', (t) => {
  const { cwd, open } = fixture(t)
  const db = open()
  const here = db.reserveRepair(identity())
  const otherProject = db.reserveRepair({ ...identity(), project: 'api' })
  const otherTopic = db.reserveRepair({ ...identity(), root: 'branch-2' })
  assert.deepEqual(db.repairs('api', here.root), [otherProject])
  assert.deepEqual(db.repairs('web', 'branch-2'), [otherTopic])
  assert.deepEqual(db.repairs('web', here.root), [here])
  assert.deepEqual(db.repairs('api', 'branch-2'), [])
  assert.throws(
    () => db.reserveRepair({ ...identity(), project: 'elsewhere', id: here.id }),
    /reserved/,
  )
  const child = open(join(cwd, 'child.sqlite'))
  assert.equal(child.repair(here.id), undefined)
  assert.deepEqual(child.repairs(here.project, here.root), [])
})

test('rejects malformed identities, prompt fields and invalid target or transition payloads', (t) => {
  const { open } = fixture(t)
  const db = open()
  for (const patch of [
    { id: 'invalid' },
    { head: 'a'.repeat(10) },
    { digest: '0'.repeat(63) },
    { root: '' },
    { project: ' ' },
    { branch: '../bad' },
    { title: '' },
    { prompt: 'private' },
    { replies: ['hidden'] },
    { phase: 'ready' },
  ]) {
    assert.throws(() => db.reserveRepair({ ...identity(), ...patch }))
  }
  const row = db.reserveRepair({ ...identity(), head: 'b'.repeat(64) })
  for (const invalid of [
    { phase: 'creating' },
    { phase: 'created' },
    { ...created, target: 'root' },
    { ...created, target: 'z'.repeat(24) },
    { ...created, target: '0'.repeat(25) },
    { ...created, prompt: 'private' },
    { ...failed, target },
  ]) {
    assert.throws(() => db.advanceRepair(row.id, 'creating', invalid as typeof created))
  }
  assert.deepEqual(db.repair(row.id), row)
  assert.equal(repairReceipt.safeParse({ ...row, target }).success, false)
  assert.equal(repairReceipt.safeParse({ ...row, phase: 'ready' }).success, false)
  assert.equal(
    repairReceipt.safeParse({ ...row, phase: 'ready', target, body: 'not allowed' }).success,
    false,
  )
})

test('database write interruption does not release an in-flight reservation', (t) => {
  const { open, file } = fixture(t)
  const db = open()
  const row = db.reserveRepair(identity())
  const raw = new DatabaseSync(file)
  try {
    raw.exec(
      "CREATE TRIGGER deny BEFORE UPDATE ON repair_receipts BEGIN SELECT RAISE(ABORT,'injected'); END",
    )
    assert.throws(() => db.advanceRepair(row.id, 'creating', created))
    assert.deepEqual(db.repair(row.id), row)
    assert.throws(() => db.reserveRepair(identity()), /reserved/)
    raw.exec('DROP TRIGGER deny')
  } finally {
    raw.close()
  }
  assert.equal(db.advanceRepair(row.id, 'creating', created).phase, 'created')
})

test('old journals upgrade in place and recovery copies preserve pending child IDs', async (t) => {
  const { open, close, file, cwd } = fixture(t)
  const prior = join(cwd, 'prior')
  mkdirSync(prior)
  const migrations = 'server/db/migrations'
  for (const name of readdirSync(migrations).filter((name) => name < '20261229100515')) {
    mkdirSync(join(prior, name))
    copyFileSync(join(migrations, name, 'migration.sql'), join(prior, name, 'migration.sql'))
  }
  const legacy = open(file, prior)
  legacy.save({ key: 'projects', value: ['existing'] })
  close(legacy)
  const db = open()
  assert.deepEqual(db.snapshot().projects, ['existing'])
  assert.deepEqual(db.repairs('web', 'branch-1'), [])
  const first = db.reserveRepair(identity())
  const receipt = db.advanceRepair(first.id, 'creating', created)
  const backup = join(cwd, 'recovery.sqlite')
  await snapshot(file, backup, Number.MAX_SAFE_INTEGER)
  await inspect(backup, checkoutOwner(cwd, 'local'))
  detachThreads(backup)
  const recovered = open(backup)
  assert.deepEqual(recovered.repair(first.id), receipt)
  assert.throws(() => recovered.reserveRepair(identity()), /reserved/)
  assert.equal(recovered.advanceRepair(first.id, 'created', ready).phase, 'ready')
  assert.deepEqual(db.repair(first.id), receipt)
})

function pendingFixture() {
  const input = identity()
  const topic = {
    branch: 'refs/heads/topic',
    base: 'refs/heads/main',
    head: input.head,
    tip: 'b'.repeat(40),
    ancestor: 'c'.repeat(40),
    paths: ['z.ts', 'a.ts'],
  }
  input.root = branchTopicId(input.project, topic)
  const brief = prepareRepair.parse({
    action: 'prepare',
    id: input.id,
    root: input.root,
    branch: input.branch,
    title: input.title,
    topic,
    instructions: 'private instruction',
    checks: ['run tests'],
    replies: [{ id: 'reply', author: 'Ada', created: 12, body: 'private evidence' }],
  })
  input.digest = revisionOf(brief)
  return { input, brief }
}

test('only a confirmed target unlocks the canonical retry brief across restarts, with no payload in history', (t) => {
  const { open, close, file } = fixture(t)
  const { input, brief } = pendingFixture()
  const initial = open()
  assert.equal(initial.pendingRepair(input.id), undefined)
  const reservation = initial.reserveRepair(input, {
    ...brief,
    instructions: ' private instruction ',
    topic: { ...brief.topic, paths: ['z.ts', 'a.ts'] },
  })
  assert.equal(initial.pendingRepair(input.id), undefined)
  close(initial)
  const reopened = open()
  assert.deepEqual(reopened.repair(input.id), reservation)
  assert.equal(reopened.pendingRepair(input.id), undefined)
  const child = reopened.advanceRepair(input.id, 'creating', created)
  close(reopened)
  const retry = open()
  assert.deepEqual(retry.pendingRepair(input.id), brief)
  assert.deepEqual(retry.repairs(input.project, input.root), [child])
  assert.equal(JSON.stringify(child).includes('private'), false)
  retry.advanceRepair(input.id, 'created', ready)
  assert.equal(retry.pendingRepair(input.id), undefined)
  const raw = new DatabaseSync(file, { readOnly: true })
  try {
    assert.equal(raw.prepare('SELECT count(*) AS n FROM repair_pending').get()?.n, 0)
  } finally {
    raw.close()
  }
})

test('failed reservations erase private data and pre-migration receipts remain readable without inventing briefs', (t) => {
  const { open, close, file, cwd } = fixture(t)
  const prior = join(cwd, 'prior-retry')
  mkdirSync(prior)
  const migrations = 'server/db/migrations'
  for (const name of readdirSync(migrations).filter((name) => name < '20261229101337')) {
    mkdirSync(join(prior, name))
    copyFileSync(join(migrations, name, 'migration.sql'), join(prior, name, 'migration.sql'))
  }
  const legacy = open(file, prior)
  const old = legacy.reserveRepair(identity())
  const confirmed = legacy.advanceRepair(old.id, 'creating', created)
  close(legacy)
  const db = open()
  assert.deepEqual(db.repair(old.id), confirmed)
  assert.equal(db.pendingRepair(old.id), undefined)
  const { input, brief } = pendingFixture()
  db.reserveRepair(input, brief)
  db.advanceRepair(input.id, 'creating', failed)
  assert.equal(db.pendingRepair(input.id), undefined)
  assert.equal(db.repair(input.id)?.phase, 'failed')
  const raw = new DatabaseSync(file, { readOnly: true })
  try {
    assert.equal(raw.prepare('SELECT count(*) AS n FROM repair_pending').get()?.n, 0)
  } finally {
    raw.close()
  }
})

test('brief writes and terminal erasure roll back with their receipt on database failure', (t) => {
  const { open, file } = fixture(t)
  const db = open()
  const { input, brief } = pendingFixture()
  const raw = new DatabaseSync(file)
  try {
    raw.exec(
      "CREATE TRIGGER deny_insert BEFORE INSERT ON repair_pending BEGIN SELECT RAISE(ABORT,'injected'); END",
    )
    assert.throws(() => db.reserveRepair(input, brief), {
      message: /^Cannot save the pending repair brief\. Check local storage and retry\.$/,
    })
    assert.equal(db.repair(input.id), undefined)
    assert.deepEqual(db.repairs(input.project, input.root), [])
    raw.exec('DROP TRIGGER deny_insert')
    raw.exec(
      'CREATE TRIGGER skip_insert BEFORE INSERT ON repair_pending BEGIN SELECT RAISE(IGNORE); END',
    )
    assert.throws(() => db.reserveRepair(input, brief), /Cannot save/)
    assert.equal(db.repair(input.id), undefined)
    raw.exec('DROP TRIGGER skip_insert')
    db.reserveRepair(input, brief)
    const row = db.advanceRepair(input.id, 'creating', created)
    raw.exec(
      "CREATE TRIGGER deny_delete BEFORE DELETE ON repair_pending BEGIN SELECT RAISE(ABORT,'injected'); END",
    )
    assert.throws(() => db.advanceRepair(input.id, 'created', ready))
    assert.deepEqual(db.repair(input.id), row)
    assert.deepEqual(db.pendingRepair(input.id), brief)
    raw.exec('DROP TRIGGER deny_delete')
    raw.exec(
      'CREATE TRIGGER skip_delete BEFORE DELETE ON repair_pending BEGIN SELECT RAISE(IGNORE); END',
    )
    assert.throws(() => db.advanceRepair(input.id, 'created', ready), /receipt changed/)
    assert.deepEqual(db.repair(input.id), row)
    assert.deepEqual(db.pendingRepair(input.id), brief)
    raw.exec('DROP TRIGGER skip_delete')
    db.advanceRepair(input.id, 'created', ready)
    assert.equal(db.pendingRepair(input.id), undefined)
  } finally {
    raw.close()
  }
})

test('project, topic, identity and content must match at reservation and recovery', (t) => {
  const { open, file } = fixture(t)
  const db = open()
  const { input, brief } = pendingFixture()
  for (const patch of [
    { project: 'other' },
    { id: randomUUID() },
    { branch: 'other' },
    { head: 'f'.repeat(40) },
    { root: 'other' },
    { title: 'other' },
    { digest: revisionOf(['other']) },
  ])
    assert.throws(() => db.reserveRepair({ ...input, ...patch }, brief), /receipt changed/)
  assert.throws(
    () => db.reserveRepair(input, { ...brief, instructions: 'changed' }),
    /receipt changed/,
  )
  assert.throws(() => db.reserveRepair(input, { ...brief, checks: [] }), /receipt changed/)
  assert.equal(db.repair(input.id), undefined)
  db.reserveRepair(input, brief)
  const row = db.advanceRepair(input.id, 'creating', created)
  const raw = new DatabaseSync(file)
  try {
    for (const bad of [
      JSON.stringify({ ...brief, checks: ['changed'] }),
      'private malformed JSON',
    ]) {
      raw.prepare('UPDATE repair_pending SET payload=? WHERE id=?').run(bad, input.id)
      assert.throws(() => db.pendingRepair(input.id), {
        message:
          /^Repair receipt changed or is unavailable\. Refresh the thread before continuing\.$/,
      })
      assert.deepEqual(db.repair(input.id), row)
    }
    raw
      .prepare('UPDATE repair_pending SET payload=? WHERE id=?')
      .run(JSON.stringify(brief), input.id)
    raw.prepare("UPDATE repair_receipts SET project='other' WHERE id=?").run(input.id)
    assert.throws(() => db.pendingRepair(input.id), /receipt changed/)
  } finally {
    raw.close()
  }
})
