import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { createLoops } from '../server/codex/loop.ts'
import { detachThreads, inspect, snapshot } from '../server/db/backupFile.ts'
import { checkoutOwner } from '../server/db/ownership.ts'
import { openStore } from '../server/storage.ts'
import type { Goal, GoalInput } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

const input: GoalInput = {
  title: 'Delivery',
  instructions: 'Repair',
  checks: ['Verify'],
  repo: 'web',
  budget: 2,
  write: false,
}
const list = { action: 'list' }
const save = (id: string, data = input, revision?: string) => ({
  action: 'save',
  id,
  input: data,
  revision,
})
const discard = (id: string, revision: string) => ({ action: 'discard', id, revision })
function goal(requestId: string): Goal {
  return {
    ...input,
    requestId,
    id: randomUUID(),
    started: Date.now(),
    status: 'running',
    steps: [],
    feedback: [],
    cycle: 1,
    next: 'Lead',
    note: 'Starting',
  }
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'factory-drafts-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'factory.sqlite')
  const open = (path = file, migrations?: string) => {
    const db = openStore(root, path, migrations, 'test')
    return db
  }
  return { root, file, open }
}

test('stale loop catalogs cannot launch a second goal with changed write access', (t) => {
  const db = fixture(t).open()
  let attempts = 0
  const runner = {
    find: () => undefined,
    start() {
      attempts++
      throw Error('Fixture refuses launch')
    },
  }
  const first = createLoops(db, runner)
  const stale = createLoops(db, runner)
  t.after(() => {
    first.close()
    stale.close()
    db.close()
  })
  const request = { action: 'start', requestId: randomUUID(), input }
  const [accepted] = first.handle(request)
  assert.throws(() => stale.handle({ ...request, input: { ...input, write: true } }))
  assert.equal(attempts, 1)
  assert.deepEqual(db.goals(), [JSON.parse(JSON.stringify(accepted))])
  assert.equal(first.handle(request)[0].id, accepted.id)
  assert.equal(attempts, 1)
})

test('goal receipts are unique across inserts and immutable through checkpoints', (t) => {
  const db = fixture(t).open()
  t.after(() => db.close())
  const id = randomUUID()
  const original = goal(id)
  db.saveGoal(original)
  assert.throws(() => db.saveGoal(goal(id)), /already belongs/)
  assert.throws(() => db.saveGoal({ ...goal(id), write: true }), /already belongs/)
  assert.throws(() => db.saveGoal({ ...original, requestId: randomUUID() }), /Cannot change/)
  assert.throws(() => db.saveGoal({ ...original, requestId: undefined }), /Cannot change/)
  const legacy = { ...goal(randomUUID()), requestId: undefined }
  db.saveGoal(legacy)
  assert.throws(() => db.saveGoal({ ...legacy, requestId: id }), /Cannot change/)
  assert.throws(() => db.saveGoal({ ...legacy, requestId: randomUUID() }), /Cannot change/)
  db.saveGoal({ ...original, status: 'paused' })
  const rows = db.goals()
  assert.equal(rows.length, 2)
  assert.deepEqual(
    rows.find((row) => row.requestId === id),
    { ...original, status: 'paused' },
  )
  assert.equal(rows.find((row) => row.id === legacy.id)?.requestId, undefined)
})

test('partial drafts survive restart and are isolated by project and checkout', (t) => {
  const { open, root } = fixture(t)
  const id = randomUUID()
  const db = open()
  const partial = { ...input, title: '', instructions: '', checks: [] }
  const rows = db.goalDrafts('web', save(id, partial))
  db.close()
  const reopened = open()
  const other = open(join(root, 'other.sqlite'))
  try {
    assert.deepEqual(reopened.goalDrafts('web', list), rows)
    assert.deepEqual(reopened.goalDrafts('api', list), [])
    assert.deepEqual(other.goalDrafts('web', list), [])
    assert.throws(() =>
      reopened.goalDrafts('api', save(id, { ...input, repo: 'api' }, rows[0].revision)),
    )
    assert.throws(() => reopened.goalDrafts('api', discard(id, rows[0].revision)))
    assert.throws(() => reopened.assertGoalDraft('api', id, rows[0].revision, partial))
    assert.throws(() => reopened.goalDrafts('api', save(randomUUID())), /matching project/)
    const pipeline = { ...freezeTeam(standard, []), repo: 'api' }
    assert.throws(
      () => reopened.goalDrafts('web', save(randomUUID(), { ...input, pipeline })),
      /matching project/,
    )
    assert.deepEqual(reopened.goalDrafts('web', list), rows)
  } finally {
    other.close()
    reopened.close()
  }
})

test('saved Team context must exist and match exactly before a new revision', (t) => {
  const db = fixture(t).open()
  t.after(() => db.close())
  const message = { id: 'one', author: 'Ada', body: 'Investigate', created: 1 }
  const source = { channel: 'team', root: 'one', selected: 'one', messages: [message] }
  const id = randomUUID()
  const data = { ...input, source }
  assert.throws(() => db.goalDrafts('web', save(id, data)), /Team thread changed/)
  db.save({ key: 'team', value: [{ ...message, repo: 'web', channel: 'team' }] })
  const [saved] = db.goalDrafts('web', save(id, data))
  db.save({ key: 'team', value: [] })
  assert.throws(
    () => db.goalDrafts('web', save(id, { ...data, write: true }, saved.revision)),
    /Team thread changed/,
  )
  assert.deepEqual(db.goalDrafts('web', list), [saved])
})

test('CAS compares revisions, replays identical saves and prevents stale launch and resurrection', (t) => {
  const { open } = fixture(t)
  const db = open()
  const id = randomUUID()
  db.assertNoGoalDraft('web', id)
  assert.throws(() => db.assertGoalDraft('web', id, randomUUID(), input))
  assert.throws(() => db.goalDrafts('web', save(id, input, randomUUID())))
  const [a] = db.goalDrafts('web', save(id))
  assert.deepEqual(db.goalDrafts('web', save(id)), [a])
  assert.throws(() => db.assertNoGoalDraft('web', id))
  const edited = { ...input, write: true }
  const [b] = db.goalDrafts('web', save(id, edited, a.revision))
  assert.notEqual(a.revision, b.revision)
  assert.deepEqual(db.goalDrafts('web', save(id, edited, a.revision)), [b])
  assert.throws(() => db.goalDrafts('web', save(id, input, a.revision)))
  assert.throws(() => db.goalDrafts('web', discard(id, a.revision)))
  assert.throws(() => db.assertGoalDraft('web', id, a.revision, edited))
  assert.throws(() => db.assertGoalDraft('web', id, b.revision, input))
  db.assertGoalDraft('web', id, b.revision, edited)
  assert.throws(() => db.saveGoal(goal(id)))
  assert.deepEqual(db.goals(), [])
  assert.deepEqual(db.goalDrafts('web', discard(id, b.revision)), [])
  db.close()
  const restored = open()
  t.after(() => restored.close())
  assert.deepEqual(restored.goalDrafts('web', discard(id, b.revision)), [])
  assert.throws(() => restored.assertNoGoalDraft('web', id))
  assert.throws(() => restored.goalDrafts('web', save(id)))
  assert.throws(() => restored.goalDrafts('web', save(id, edited, b.revision)))
  assert.throws(() => restored.assertGoalDraft('web', id, b.revision, edited))
})

test('failed deletion rolls back goal insertion, successful launch consumes once across restart', (t) => {
  const { file, open } = fixture(t)
  const db = open()
  const id = randomUUID()
  const [saved] = db.goalDrafts('web', save(id))
  const raw = new DatabaseSync(file)
  const launch = goal(id)
  try {
    raw.exec(
      "CREATE TRIGGER fail_consume BEFORE DELETE ON goal_drafts BEGIN SELECT RAISE(ABORT,'abort'); END",
    )
    assert.throws(() => db.saveGoal(launch))
    assert.deepEqual(db.goals(), [])
    assert.deepEqual(db.goalDrafts('web', list), [saved])
    raw.exec('DROP TRIGGER fail_consume')
    db.saveGoal(launch)
    db.saveGoal({ ...launch, status: 'paused' })
    assert.equal(raw.prepare('select count(*) n from goal_drafts').get()?.n, 0)
  } finally {
    raw.close()
    db.close()
  }
  const restored = open()
  t.after(() => restored.close())
  assert.equal(restored.goals().length, 1)
  assert.throws(() => restored.assertGoalDraft('web', id, saved.revision, input))
  assert.throws(() => restored.assertNoGoalDraft('web', id))
  assert.throws(() => restored.goalDrafts('web', save(id)))
  assert.throws(() => restored.goalDrafts('web', save(id, input, saved.revision)))
})

test('capacity applies to visible drafts per project with deterministic ordering', (t) => {
  const db = fixture(t).open()
  t.after(() => db.close())
  for (let i = 0; i < 30; i++) db.goalDrafts('web', save(randomUUID()))
  const rows = db.goalDrafts('web', list)
  assert.equal(rows.length, 30)
  assert.deepEqual(
    rows,
    rows.slice().sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id)),
  )
  assert.throws(() => db.goalDrafts('web', save(randomUUID())), /30/)
  db.goalDrafts('api', save(randomUUID(), { ...input, repo: 'api' }))
  db.goalDrafts('web', save(rows[1].id, { ...input, title: 'Updated' }, rows[1].revision))
  db.goalDrafts('web', discard(rows[0].id, rows[0].revision))
  assert.equal(db.goalDrafts('web', save(randomUUID())).length, 30)
})

test('old journal upgrades preserve launch IDs, and standalone recovery copies preserve drafts', async (t) => {
  const { root, file, open } = fixture(t)
  const prior = join(root, 'prior')
  mkdirSync(prior)
  const source = 'server/db/migrations'
  for (const name of readdirSync(source).filter((name) => name < '20261229084307')) {
    mkdirSync(join(prior, name))
    copyFileSync(join(source, name, 'migration.sql'), join(prior, name, 'migration.sql'))
  }
  open(file, prior).close()
  const old = new DatabaseSync(file)
  const requestId = randomUUID()
  const legacy = [goal(requestId), { ...goal(requestId), write: true }]
  for (const row of legacy)
    old.prepare('INSERT INTO goals(id,body) VALUES (?,?)').run(row.id, JSON.stringify(row))
  old.close()
  const db = open()
  const copy = join(root, 'backup.sqlite')
  const rows = db.goalDrafts('web', save(randomUUID()))
  try {
    assert.throws(() => db.goalDrafts('web', save(requestId)))
    assert.throws(() => db.saveGoal(goal(requestId)), /already belongs/)
    await snapshot(file, copy, Number.MAX_SAFE_INTEGER)
  } finally {
    db.close()
  }
  assert.equal((await inspect(copy, checkoutOwner(root, 'test'))).goals, 2)
  detachThreads(copy)
  const restored = open(copy)
  t.after(() => restored.close())
  assert.deepEqual(restored.goalDrafts('web', list), rows)
  assert.deepEqual(restored.goals(), legacy)
})
