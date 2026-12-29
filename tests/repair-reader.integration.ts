import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { readRepairJournal, readRepairRows } from '../server/db/repairReader.ts'
import { checkoutId } from '../server/scopes.ts'
import { openStore } from '../server/storage.ts'
import { workspaceFile } from '../server/workspaceFile.ts'
import type { Goal, GoalInput } from '../shared/loops.ts'

const input: GoalInput = {
  title: 'Repair',
  repo: 'app',
  instructions: 'Fix',
  checks: ['check'],
  budget: 1,
  write: false,
}
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'repair reader #%-'))
  const old = { HOME: process.env.HOME, FACTORY_DB: process.env.FACTORY_DB }
  process.env.HOME = dir
  process.env.FACTORY_DB = join(dir, 'factory.sqlite')
  t.after(() => {
    for (const [name, val] of Object.entries(old))
      if (val === undefined) delete process.env[name]
      else process.env[name] = val
    rmSync(dir, { recursive: true, force: true })
  })
  const checkout = { path: dir, key: 'folder:git:repo' }
  const target = checkoutId(dir, checkout.key)
  const file = process.env.FACTORY_DB + '.' + checkoutId(dir, 'folder')
  const id = randomUUID()
  const read = () => readRepairJournal(target, checkout, id)
  const initialize = (path = file, key = checkout.key) =>
    openStore(dir, path, undefined, key).close()
  const edit = (fn: (db: DatabaseSync) => void, path = file) => {
    const db = new DatabaseSync(path)
    try {
      fn(db)
    } finally {
      db.close()
    }
  }
  return { dir, file, checkout, target, id, read, initialize, edit }
}

test('cold explicit child journal preserves draft and discarded tombstone without writes or ownership', (t) => {
  const { dir, file, read, id, checkout } = fixture(t)
  const store = openStore(dir, file, undefined, checkout.key)
  const [draft] = store.goalDrafts('app', { action: 'save', id, input })
  store.close()
  const lock = new DatabaseSync(file + '.owner')
  lock.exec('BEGIN EXCLUSIVE')
  try {
    const files = readdirSync(dir)
    const bytes = readFileSync(file)
    assert.deepEqual(read(), { draft: { project: 'app', input }, goals: [], tasks: [] })
    assert.deepEqual(readdirSync(dir), files)
    assert.deepEqual(readFileSync(file), bytes)
    assert.ok(lock.isTransaction)
  } finally {
    lock.close()
  }
  const reopened = openStore(dir, file, undefined, checkout.key)
  reopened.goalDrafts('app', { action: 'discard', id, revision: draft.revision })
  reopened.close()
  assert.deepEqual(read(), { draft: { project: 'app', input: null }, goals: [], tasks: [] })
})

test('only matching launches, including duplicate request receipts, and their tasks are returned', (t) => {
  const { initialize, id, read, edit } = fixture(t)
  initialize()
  const goal = (name: string, requestId: string): Goal => ({
    ...input,
    id: name,
    requestId,
    status: 'review',
    cycle: 1,
    next: 'Reviewer',
    steps: [],
    note: '',
    feedback: [],
    started: 1,
  })
  const first = goal('a', id),
    second = goal('b', id)
  const task = (id: number, goal: string) => ({
    id,
    goal,
    repo: 'app',
    title: 'Test',
    branch: 'fix',
    seconds: 0,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Review',
    entries: [],
  })
  edit((db) => {
    for (const row of [first, goal('c', randomUUID()), second])
      db.prepare('insert into goals(id,body) values (?,?)').run(row.id, JSON.stringify(row))
    db.prepare('insert into state(name,body) values (?,?)').run(
      'tasks',
      JSON.stringify([task(1, 'a'), task(2, 'c'), task(3, 'b')]),
    )
    db.prepare('insert into state(name,body) values (?,?)').run('team', 'not json')
    db.exec('DROP TABLE jobs')
  })
  assert.deepEqual(read(), { goals: [first, second], tasks: [task(1, 'a'), task(3, 'b')] })
  edit((db) =>
    db
      .prepare('update goals set body=? where id=?')
      .run(JSON.stringify({ ...first, id: 'wrong' }), 'a'),
  )
  assert.throws(read, /verify/)
})

test('missing, foreign, unbound, ambiguous and corrupt journals fail without creating databases', (t) => {
  const { dir, read, initialize, file, edit } = fixture(t)
  assert.throws(read, /verify/)
  assert.deepEqual(readdirSync(dir), [])
  initialize(file, 'folder:git:other')
  assert.throws(read, /verify/)
  edit((db) => db.exec('delete from checkout_binding'))
  assert.throws(read, /verify/)
  initialize()
  edit((db) =>
    db.exec('insert into checkout_binding select 2,directory,repository from checkout_binding'),
  )
  assert.throws(read, /verify/)
  writeFileSync(file, 'invalid')
  assert.throws(read, /verify/)
  process.env.FACTORY_DB = ':memory:'
  assert.throws(read, /verify/)
})

test('pending WAL is never read as a checkpoint or modified', (t) => {
  const { initialize, file, read } = fixture(t)
  initialize()
  const writer = new DatabaseSync(file)
  try {
    writer.exec('BEGIN IMMEDIATE;DELETE FROM checkout_binding;COMMIT')
    const wal = readFileSync(file + '-wal')
    assert.throws(read, /verify/)
    assert.deepEqual(readFileSync(file + '-wal'), wal)
  } finally {
    writer.close()
  }
  assert.throws(read, /verify/)
})

test('default journals honor replaced repository fallback and reject two exact owners', (t) => {
  const { dir, initialize, read, checkout } = fixture(t)
  delete process.env.FACTORY_DB
  const original = workspaceFile(dir, 'folder')
  const alternate = workspaceFile(dir, checkout.key)
  initialize(original, 'folder:git:old')
  initialize(alternate)
  assert.deepEqual(read(), { goals: [], tasks: [] })
  copyFileSync(alternate, original)
  assert.throws(read, /verify/)
})

test('legacy journal requires an existing exact claim, never creates one', (t) => {
  const { dir, initialize, read } = fixture(t)
  delete process.env.FACTORY_DB
  const base = join(dir, '.software-factory')
  mkdirSync(base)
  const legacy = join(base, createHash('sha256').update(dir).digest('hex').slice(0, 20) + '.sqlite')
  initialize(legacy)
  const prior = readdirSync(base)
  assert.throws(read, /verify/)
  assert.deepEqual(readdirSync(base), prior)
  assert.equal(workspaceFile(dir, 'folder'), legacy)
  assert.deepEqual(read(), { goals: [], tasks: [] })
})

test('live and dormant lookups reject reviewer identity conflicts even without a goal link', (t) => {
  const { initialize, id, edit, read } = fixture(t)
  initialize()
  const goal: Goal = {
    ...input,
    id: 'g',
    requestId: id,
    status: 'review',
    cycle: 1,
    next: 'Reviewer',
    steps: [
      {
        role: 'Reviewer',
        cycle: 1,
        id: 5,
        job: 'review',
        started: 1,
        commands: [],
        failed: 0,
        files: [],
        prompt: 'Verify',
      },
    ],
    note: '',
    feedback: [],
    started: 1,
  }
  const task = {
    id: 5,
    job: 'review',
    goal: 'g',
    repo: 'app',
    title: 'Review',
    branch: 'fix',
    seconds: 0,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Review',
    entries: [],
  }
  edit((client) => {
    client.prepare('insert into goals(id,body) values (?,?)').run(goal.id, JSON.stringify(goal))
    client.prepare('insert into state(name,body) values (?,?)').run('tasks', JSON.stringify([task]))
    assert.deepEqual(readRepairRows(drizzle({ client }), id), { goals: [goal], tasks: [task] })
  })
  assert.deepEqual(read(), { goals: [goal], tasks: [task] })
  for (const rows of [
    [{ ...task, goal: undefined, job: 'other' }],
    [{ ...task, goal: 'other', id: 6 }],
    [{ ...task, job: undefined }],
    [task, task],
  ]) {
    edit((client) => {
      client.prepare("update state set body=? where name='tasks'").run(JSON.stringify(rows))
      assert.throws(() => readRepairRows(drizzle({ client }), id), /verify/)
    })
    assert.throws(read, /verify/)
  }
})

test('a byte-identical journal swapped before close cannot satisfy the original read', (t) => {
  const { file, initialize, read } = fixture(t)
  initialize()
  const replacement = file + '.copy'
  copyFileSync(file, replacement)
  const close = DatabaseSync.prototype.close
  let swapped = false
  const mock = t.mock.method(DatabaseSync.prototype, 'close', function (this: DatabaseSync) {
    close.call(this)
    renameSync(replacement, file)
    swapped = true
  })
  try {
    assert.throws(read, /verify/)
    assert.ok(swapped)
  } finally {
    mock.mock.restore()
  }
  assert.deepEqual(read(), { goals: [], tasks: [] })
})

test('an orphaned fallback or unclaimed primary cannot stand in for a runtime checkout', (t) => {
  const { dir, initialize, checkout, read } = fixture(t)
  delete process.env.FACTORY_DB
  initialize(workspaceFile(dir, checkout.key))
  assert.throws(read, /verify/)
  initialize(workspaceFile(dir, 'folder'), 'folder')
  assert.throws(read, /verify/)
})

function approvedFixture(t: TestContext) {
  const f = fixture(t)
  f.initialize()
  const head = 'a'.repeat(40)
  const revision = '1'.repeat(64)
  const goal: Goal = {
    ...input,
    id: randomUUID(),
    requestId: f.id,
    status: 'review',
    next: 'Reviewer',
    cycle: 1,
    note: '',
    feedback: [],
    started: 1,
    steps: [
      {
        role: 'Reviewer',
        cycle: 1,
        id: 5,
        job: 'review',
        started: 1,
        commands: [],
        failed: 0,
        files: [],
        prompt: 'Verify',
        outcome: 'completed',
      },
    ],
    repair: {
      target: f.target,
      branch: 'repair',
      replies: [],
      topic: {
        branch: 'HEAD',
        head,
        base: 'refs/heads/main',
        tip: head,
        ancestor: head,
        paths: [],
      },
    },
  }
  const task = {
    id: 5,
    job: 'review',
    goal: goal.id,
    repo: goal.repo,
    title: 'Review',
    branch: 'repair',
    seconds: 1,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Done',
    decision: 'Approved',
    outcome: 'completed',
    entries: [],
    evidence: 'pass',
    acceptance: [{ text: 'check', done: true }],
    repairProof: { revision, selected: [], acknowledged: false },
  }
  f.edit((db) => {
    db.prepare('insert into goals(id,body) values (?,?)').run(goal.id, JSON.stringify(goal))
    db.prepare('insert into state(name,body) values (?,?)').run('tasks', JSON.stringify([task]))
  })
  const attempt = () => ({
    attempt: randomUUID(),
    source: f.target,
    goal: goal.id,
    revision,
    head,
    branch: 'delivery/fix',
    expected: '2'.repeat(64),
    count: 1,
  })
  const store = () => openStore(f.dir, f.file, undefined, f.checkout.key)
  return { ...f, goal, task, attempt, store }
}

test('live and dormant journals limit after matching all four approval keys and never create sidecars', (t) => {
  const f = approvedFixture(t)
  const db = f.store()
  let live
  try {
    assert.ok(!('deliveries' in db.repairJournal(f.id)))
    const attempts = Array.from({ length: 55 }, () => db.reserveDelivery(f.attempt()))
    const last = db.advanceDelivery(attempts[0].attempt, {
      phase: 'created',
      target: 'e'.repeat(24),
    })
    for (let n = 0; n < 52; n++) db.reserveDelivery({ ...f.attempt(), revision: '4'.repeat(64) })
    for (const change of [
      { source: 'd'.repeat(24) },
      { goal: randomUUID() },
      { head: '3'.repeat(40) },
    ])
      db.reserveDelivery({ ...f.attempt(), ...change })
    live = db.repairJournal(f.id)
    assert.deepEqual(live.deliveries, [last, ...attempts.slice(-50).reverse()])
  } finally {
    db.close()
  }
  const names = readdirSync(f.dir)
  assert.ok(!names.some((name) => /-wal$|-shm$/.test(name)))
  const bytes = readFileSync(f.file)
  assert.deepEqual(f.read(), live)
  assert.deepEqual(readdirSync(f.dir), names)
  assert.deepEqual(readFileSync(f.file), bytes)
})

test('only an unambiguous completed final reviewer can select a delivery', (t) => {
  const f = approvedFixture(t)
  const db = f.store()
  try {
    db.reserveDelivery(f.attempt())
  } finally {
    db.close()
  }
  assert.equal(f.read().deliveries?.length, 1)
  const update = (rows: unknown[]) =>
    f.edit((db) => {
      db.prepare("update state set body=? where name='tasks'").run(JSON.stringify(rows))
    })
  const earlier = { ...f.task, id: 3, job: 'earlier' }
  for (const change of [
    { decision: 'Reopened' },
    { repairProof: undefined },
    { evidence: '' },
    { repo: 'wrong' },
    { goalRole: 'Builder' },
    { goalCycle: 2 },
    { repairProof: { ...f.task.repairProof, revision: 'f'.repeat(64) } },
  ]) {
    update([earlier, { ...f.task, ...change }])
    assert.ok(!('deliveries' in f.read()))
  }
  update([f.task, f.task])
  assert.throws(f.read, /verify/)
  update([f.task])
  const duplicate = { ...f.goal, id: randomUUID(), steps: [] }
  f.edit((db) => {
    db.prepare('insert into goals(id,body) values (?,?)').run(
      duplicate.id,
      JSON.stringify(duplicate),
    )
  })
  const result = f.read()
  assert.equal(result.goals.length, 2)
  assert.ok(!('deliveries' in result))
})

test('legacy or malformed delivery data cannot hide ordinary progress or return partial history', (t) => {
  const f = approvedFixture(t)
  const db = f.store()
  const first = f.attempt()
  try {
    db.reserveDelivery(first)
    db.reserveDelivery(f.attempt())
  } finally {
    db.close()
  }
  const ordinary = { goals: [f.goal], tasks: [f.task] }
  assert.equal(f.read().deliveries?.length, 2)
  for (const statement of [
    "UPDATE delivery_receipts SET count=0 WHERE attempt='" + first.attempt + "'",
    'UPDATE delivery_receipts SET count=1,updated=42',
    'DROP TABLE delivery_receipts',
  ]) {
    f.edit((client) => {
      client.exec(statement)
      assert.deepEqual(readRepairRows(drizzle({ client }), f.id), ordinary)
    })
    assert.deepEqual(f.read(), ordinary)
  }
})

test('duplicate attempt UUIDs with different casing suppress delivery evidence', (t) => {
  const f = approvedFixture(t)
  const db = f.store()
  const first = { ...f.attempt(), attempt: 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa' }
  const second = f.attempt()
  try {
    db.reserveDelivery(first)
    db.reserveDelivery(second)
  } finally {
    db.close()
  }
  f.edit((client) => {
    client
      .prepare('UPDATE delivery_receipts SET attempt=? WHERE attempt=?')
      .run(first.attempt.toUpperCase(), second.attempt)
    assert.ok(!('deliveries' in readRepairRows(drizzle({ client }), f.id)))
  })
  assert.deepEqual(f.read(), { goals: [f.goal], tasks: [f.task] })
})
