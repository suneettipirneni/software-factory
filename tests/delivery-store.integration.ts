import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { detachThreads, inspect, snapshot } from '../server/db/backupFile.ts'
import { deliveryStore } from '../server/db/deliveries.ts'
import { bindCheckout, checkoutOwner } from '../server/db/ownership.ts'
import type { DeliveryAdvance, DeliveryIdentity } from '../shared/deliveryReceipt.ts'

const source = 'a'.repeat(24)
const created = { phase: 'created', target: 'b'.repeat(24) } as const
const staged = { phase: 'staged' } as const
const failed = { phase: 'failed' } as const
const incomplete = { phase: 'incomplete' } as const
const migrations = 'server/db/migrations'

function identity(): DeliveryIdentity {
  return {
    attempt: randomUUID(),
    source,
    goal: randomUUID(),
    branch: 'delivery/fix',
    head: '1'.repeat(40),
    revision: '2'.repeat(64),
    expected: '3'.repeat(64),
    count: 3,
  }
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-delivery-'))
  const file = join(dir, 'journal.sqlite')
  const clients = new Set<DatabaseSync>()
  function open(path = file, migrationsFolder = migrations) {
    const client = new DatabaseSync(path)
    clients.add(client)
    client.exec('PRAGMA journal_mode=WAL')
    const db = drizzle({ client })
    migrate(db, { migrationsFolder })
    bindCheckout(db, dir, 'local')
    return {
      ...deliveryStore(db),
      client,
      close() {
        client.close()
        clients.delete(client)
      },
    }
  }
  t.after(() => {
    for (const client of clients) client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { dir, file, open }
}

test('attempt ownership survives restarts, branch reuse and all terminal outcomes', (t) => {
  const { open } = fixture(t)
  const first = open()
  const input = identity()
  assert.equal(first.delivery(input.attempt), undefined)
  const reserved = first.reserveDelivery(input)
  assert.deepEqual(reserved, { ...input, phase: 'creating', updated: reserved.updated })
  assert.throws(() => first.reserveDelivery(input), /reserved/)
  first.close()
  const db = open()
  assert.deepEqual(db.delivery(input.attempt.toUpperCase()), reserved)
  assert.throws(
    () =>
      db.reserveDelivery({
        ...identity(),
        attempt: input.attempt.toUpperCase(),
        source: 'c'.repeat(24),
      }),
    /reserved/,
  )
  for (const end of [staged, incomplete, failed]) {
    const row =
      end.phase === 'staged' ? reserved : db.reserveDelivery({ ...input, attempt: randomUUID() })
    for (const event of [staged, incomplete])
      assert.throws(() => db.advanceDelivery(row.attempt, event))
    let current = row
    if (end.phase !== 'failed') {
      current = db.advanceDelivery(row.attempt, created)
      assert.deepEqual(current, { ...row, ...created, updated: current.updated })
      assert.ok(current.updated > row.updated)
      for (const event of [failed, created])
        assert.throws(() => db.advanceDelivery(row.attempt, event))
    }
    const done = db.advanceDelivery(row.attempt, end)
    assert.deepEqual(done, { ...current, ...end, updated: done.updated })
    assert.ok(done.updated > current.updated)
    for (const event of [failed, created, staged, incomplete])
      assert.throws(() => db.advanceDelivery(row.attempt, event))
    assert.deepEqual(db.delivery(row.attempt), done)
    assert.throws(() => db.reserveDelivery({ ...input, attempt: row.attempt }), /reserved/)
  }
})

test('history orders the latest 50 per source and goal despite a clock rollback', (t) => {
  const db = fixture(t).open()
  const input = identity()
  let now = 200
  t.mock.method(Date, 'now', () => now--)
  const rows = Array.from({ length: 53 }, () =>
    db.reserveDelivery({ ...input, attempt: randomUUID() }),
  )
  const otherSource = db.reserveDelivery({
    ...input,
    attempt: randomUUID(),
    source: 'd'.repeat(24),
  })
  const otherGoal = db.reserveDelivery({ ...identity(), head: 'a'.repeat(64) })
  assert.deepEqual(db.deliveries(otherSource.source, input.goal), [otherSource])
  assert.deepEqual(db.deliveries(source, otherGoal.goal), [otherGoal])
  assert.deepEqual(db.deliveries(source, input.goal), rows.slice(-50).reverse())
  const promoted = db.advanceDelivery(rows[0].attempt, created)
  assert.ok(promoted.updated > rows.at(-1)!.updated)
  assert.deepEqual(db.deliveries(source, input.goal), [promoted, ...rows.slice(-49).reverse()])
  assert.ok(otherSource.updated < rows[0].updated)
})

test('malformed identities, unexpected private fields and self-targets never persist', (t) => {
  const db = fixture(t).open()
  const input = identity()
  for (const patch of [
    { goal: 'invalid' },
    { attempt: 'bad' },
    { source: 'root' },
    { branch: '../bad' },
    { head: '0' },
    { count: 0 },
    { count: 51 },
    { revision: 'bad' },
    { expected: 'bad' },
    { patch: 'private' },
    { phase: 'staged' },
  ]) {
    assert.throws(() => db.reserveDelivery({ ...input, ...patch }))
  }
  assert.deepEqual(db.deliveries(source, input.goal), [])
  assert.throws(() => db.deliveries('root', input.goal))
  assert.throws(() => db.deliveries(source, 'invalid'))
  assert.throws(() => db.advanceDelivery(input.attempt, created))
  const row = db.reserveDelivery(input)
  for (const event of [
    { phase: 'created' },
    { ...created, target: source },
    { ...created, target: 'bad' },
    { ...created, branch: 'rewrite' },
    { ...failed, target: created.target },
    { phase: 'creating' },
  ]) {
    assert.throws(() => db.advanceDelivery(row.attempt, event as DeliveryAdvance))
    assert.deepEqual(db.delivery(row.attempt), row)
  }
})

test('SQLite interruptions roll back reservation and advancement without losing target', (t) => {
  const { open } = fixture(t)
  const db = open()
  const input = identity()
  db.client.exec(
    "CREATE TRIGGER deny BEFORE INSERT ON delivery_receipts BEGIN SELECT RAISE(ABORT,'disk full'); END",
  )
  assert.throws(() => db.reserveDelivery(input))
  assert.equal(db.delivery(input.attempt), undefined)
  db.client.exec('DROP TRIGGER deny')
  db.reserveDelivery(input)
  const row = db.advanceDelivery(input.attempt, created)
  db.client.exec(
    "CREATE TRIGGER deny AFTER UPDATE ON delivery_receipts BEGIN SELECT RAISE(ABORT,'disk full'); END",
  )
  assert.throws(() => db.advanceDelivery(input.attempt, staged))
  db.close()
  const restored = open()
  assert.deepEqual(restored.delivery(input.attempt), row)
  restored.client.exec('DROP TRIGGER deny')
  const done = restored.advanceDelivery(row.attempt, incomplete)
  assert.deepEqual(done, { ...row, ...incomplete, updated: done.updated })
})

test('pre-delivery journals upgrade without data loss and recovery copies retain attempt ownership', async (t) => {
  const { dir, file, open } = fixture(t)
  const prior = join(dir, 'prior')
  mkdirSync(prior)
  for (const name of readdirSync(migrations).filter((name) => name < '20261229113601')) {
    mkdirSync(join(prior, name))
    copyFileSync(join(migrations, name, 'migration.sql'), join(prior, name, 'migration.sql'))
  }
  const legacy = open(file, prior)
  legacy.client.prepare('insert into state(name,body) values (?,?)').run('projects', '["existing"]')
  legacy.close()
  const db = open()
  assert.equal(
    db.client.prepare("select body from state where name='projects'").get()?.body,
    '["existing"]',
  )
  const input = identity()
  db.reserveDelivery(input)
  const row = db.advanceDelivery(input.attempt, created)
  const copy = join(dir, 'backup.sqlite')
  await snapshot(file, copy, Number.MAX_SAFE_INTEGER)
  await inspect(copy, checkoutOwner(dir, 'local'))
  detachThreads(copy)
  const recovered = open(copy)
  assert.deepEqual(recovered.deliveries(source, input.goal), [row])
  assert.throws(() => recovered.reserveDelivery(input), /reserved/)
  assert.equal(recovered.advanceDelivery(input.attempt, staged).phase, 'staged')
  assert.deepEqual(db.delivery(input.attempt), row)
})
