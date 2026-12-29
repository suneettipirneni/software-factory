import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { openStore } from '../server/storage.ts'
import { revisionOf } from '../server/revisions.ts'
import { branchTopicId } from '../shared/branchTopic.ts'
import { prepareRepair } from '../shared/repairs.ts'
import type { RepairIdentity, RepairReceipt } from '../shared/repairReceipt.ts'

function fixture(t: TestContext) {
  const store = openStore('.', ':memory:')
  t.after(() => store.close())
  t.mock.method(Date, 'now', () => 1000)
  return store
}

function identity(n: number, project = 'app'): RepairIdentity {
  return {
    id: 'aaaabbbb-cccc-4000-8000-' + n.toString(16).padStart(12, '0'),
    project,
    root: 'thread-' + n,
    branch: 'fix/login',
    head: 'a'.repeat(40),
    title: 'Fix login',
    digest: revisionOf(n),
  }
}

function cursor(rows: RepairReceipt[]) {
  const { updated, id } = rows.at(-1)!
  return { updated, id }
}

test('tied timestamps paginate across roots, isolate projects and stop at the exact boundary', (t) => {
  const db = fixture(t)
  assert.deepEqual(db.repairPage('app'), { rows: [], more: false })
  const receipts = Array.from({ length: 36 }, (_, i) => db.reserveRepair(identity(i))).reverse()
  assert.equal(new Set(receipts.map((r) => r.updated)).size, 1)
  for (const [index, project] of ['App', 'app/docs', 'app '].entries()) {
    const other = db.reserveRepair({ ...identity(50 + index, project), root: 'thread-10' })
    assert.deepEqual(db.repairPage(project), { rows: [other], more: false })
  }
  const first = db.repairPage('app')
  assert.deepEqual(first, { rows: receipts.slice(0, 12), more: true })
  const second = db.repairPage('app', cursor(first.rows))
  assert.deepEqual(second, { rows: receipts.slice(12, 24), more: true })
  const last = db.repairPage('app', cursor(second.rows))
  assert.deepEqual(last, { rows: receipts.slice(24), more: false })
  assert.deepEqual(db.repairPage('app', cursor(last.rows)), { rows: [], more: false })
})

test('new receipts and a boundary transition do not shift the next page', (t) => {
  const db = fixture(t)
  const created = Array.from({ length: 25 }, (_, i) => {
    const { id } = db.reserveRepair(identity(i))
    return db.advanceRepair(id, 'creating', { phase: 'created', target: 'a'.repeat(24) })
  }).reverse()
  const first = db.repairPage('app')
  const before = cursor(first.rows)
  const ready = db.advanceRepair(before.id, 'created', { phase: 'ready' })
  const newer = db.reserveRepair({ ...identity(40), root: ready.root, branch: 'fix/second' })
  assert.ok(newer.updated > ready.updated && ready.updated > before.updated)
  const second = db.repairPage('app', before)
  assert.deepEqual(second, { rows: created.slice(12, 24), more: true })
  assert.deepEqual(db.repairPage('app', cursor(second.rows)), {
    rows: created.slice(24),
    more: false,
  })
  assert.deepEqual(db.repairPage('app').rows.slice(0, 2), [newer, ready])
})

test('the inbox returns receipt fields alone even while a retry brief is available', (t) => {
  const db = fixture(t)
  const input = identity(1)
  const topic = {
    branch: 'refs/heads/fix',
    head: input.head,
    base: 'refs/heads/main',
    tip: 'b'.repeat(40),
    ancestor: 'c'.repeat(40),
    paths: ['private.ts'],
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
    checks: ['private check'],
    replies: [{ id: 'note', author: 'Ada', created: 1, body: 'private reply' }],
  })
  input.digest = revisionOf(brief)
  db.reserveRepair(input, brief)
  const receipt = db.advanceRepair(input.id, 'creating', {
    phase: 'created',
    target: 'f'.repeat(24),
  })
  assert.deepEqual(db.pendingRepair(input.id), brief)
  assert.deepEqual(db.repairPage(input.project), { rows: [receipt], more: false })
})

test('invalid project or cursor cannot turn a request into an unscoped or first-page query', (t) => {
  const db = fixture(t)
  const row = db.reserveRepair(identity(1))
  const before = cursor([row])
  for (const value of [null, {}, 0, '', '   ', 'x'.repeat(141)])
    assert.throws(() => db.repairPage(value as string))
  for (const value of [
    null,
    {},
    false,
    [],
    { id: before.id },
    { updated: 1 },
    { ...before, project: 'app' },
    { ...before, id: 'bad' },
    ...[-1, 1.5, Infinity, NaN, 2 ** 53, '1', null].map((updated) => ({ ...before, updated })),
  ]) {
    assert.throws(() => db.repairPage('app', value as typeof before))
  }
  assert.deepEqual(db.repairPage('app', { ...before, id: before.id.toUpperCase() }), {
    rows: [],
    more: false,
  })
})
