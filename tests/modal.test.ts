import { deliveryPanel } from '../src/goals/comparison.ts'
import { openStore } from '../server/storage.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftReceipts } from '../src/goals/draftReceipts.ts'

for (const first of [0, 1]) {
  test(`desk ${first} cannot revive a discarded save or invalidate an unrelated draft`, () => {
    const desks = [draftReceipts(), draftReceipts()]
    const writer = desks[first]!
    const other = desks[1 - first]!
    const save = { id: 'a', revision: 'r1' }
    const removal = { id: 'a' }
    assert.ok(other.observe(save))
    assert.ok(other.observe(removal))
    if (first === 1) assert.ok(writer.observe(save))
    assert.ok(writer.observe(removal))
    assert.equal(writer.observe(save), false)
    assert.equal(writer.observe(save), false)
    assert.ok(writer.observe({ id: 'b', revision: 'r2' }))
  })
}

test('a delayed edit cannot replace its successor, including on retry', () => {
  const desk = draftReceipts()
  const edit = { id: 'a', previous: 'one', revision: 'two' }
  assert.ok(desk.observe({ id: 'a', previous: 'two', revision: 'three' }))
  assert.equal(desk.observe(edit), false)
  assert.equal(desk.observe({ id: 'a', revision: 'one' }), false)
  assert.ok(desk.observe({ id: 'a', previous: 'three', revision: 'four' }))
})

test('saving an unchanged draft is idempotent and keeps the revision usable', () => {
  const desk = draftReceipts()
  assert.ok(desk.observe({ id: 'a', revision: 'one' }))
  assert.ok(desk.observe({ id: 'a', previous: 'one', revision: 'one' }))
  assert.ok(desk.current('a', 'one'))
  assert.ok(desk.observe({ id: 'a', previous: 'one' }))
  assert.equal(desk.current('a', 'one'), false)
})

test('two clients keep the current brief across delayed saves, stale operations and retries', (t) => {
  const db = openStore(process.cwd(), ':memory:')
  t.after(() => db.close())
  const ids = Array.from({ length: 4 }, (_, i) => '12345678-0000-4000-8000-00000000000' + i)
  const clients = [draftReceipts(), draftReceipts()]
  const list = () => db.goalDrafts('web', { action: 'list' })
  const expected = new Map<string, string>()
  const check = () =>
    assert.deepEqual(new Map(list().map((row) => [row.id, row.input.title])), expected)
  const save = (id: string, title: string, revision?: string) =>
    db
      .goalDrafts('web', {
        action: 'save',
        id,
        revision,
        input: {
          title,
          repo: 'web',
          instructions: 'Check the checkout',
          checks: ['Review the tests'],
          budget: 2,
          write: false,
        },
      })
      .find((row) => row.id === id)!
  for (const first of [0, 1]) {
    const writer = clients[first],
      other = clients[1 - first]
    const [id, second] = ids.slice(first * 2)
    const delayed = save(id, 'Inventory')
    expected.set(id, 'Inventory')
    check()
    const unrelated = save(second, 'Shipping')
    expected.set(second, 'Shipping')
    check()
    const stale = list().find((row) => row.id === id)!
    const updated = save(id, 'Counts', stale.revision)
    expected.set(id, 'Counts')
    check()
    const event = { id, previous: stale.revision, revision: updated.revision }
    assert.ok(other.observe(event))
    assert.ok(writer.observe(event))
    assert.equal(writer.observe(delayed), false)
    assert.throws(() => save(id, 'Stale', stale.revision), /changed/)
    check()
    assert.throws(
      () => db.goalDrafts('web', { action: 'discard', id, revision: stale.revision }),
      /changed/,
    )
    check()
    const retry = save(id, 'Counts', updated.revision)
    assert.equal(retry.revision, updated.revision)
    const remove = { action: 'discard', id, revision: retry.revision }
    db.goalDrafts('web', remove)
    expected.delete(id)
    check()
    assert.ok(writer.observe({ id, previous: retry.revision }))
    assert.equal(writer.observe(retry), false)
    db.goalDrafts('web', remove)
    check()
    assert.deepEqual(
      list().find((row) => row.id === second),
      unrelated,
    )
  }
})

test('seed 1297040460: mixed saves, stale discards and invalid titles preserve every live row', (t) => {
  const db = openStore(process.cwd(), ':memory:')
  t.after(() => db.close())
  let seed = 1297040460
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)
  const expected = new Map<string, string>()
  const retired = new Set<string>()
  const list = () => db.goalDrafts('web', { action: 'list' })
  for (let i = 0; i < 96; i++) {
    const id = '12345678-0000-4000-8000-' + String(next() % 17).padStart(12, '0')
    const current = list().find((row) => row.id === id)
    const title = 'X'.repeat([0, 1, 119, 120, 121][next() % 5])
    const discard = next() % 3 === 0
    const stale = next() % 5 === 0
    const revision = stale ? '87654321-0000-4000-8000-000000000000' : current?.revision
    const run = () =>
      db.goalDrafts(
        'web',
        discard
          ? { action: 'discard', id, revision }
          : {
              action: 'save',
              id,
              revision,
              input: {
                title,
                repo: 'web',
                instructions: '',
                checks: [],
                budget: null,
                write: false,
              },
            },
      )
    const valid = discard
      ? !!current && !stale
      : !retired.has(id) && title.length <= 120 && (!stale || expected.get(id) === title)
    if (valid) {
      run()
      if (discard) {
        retired.add(id)
        expected.delete(id)
      } else expected.set(id, title)
    } else assert.throws(run, 'operation ' + i)
    assert.deepEqual(
      new Map(list().map((row) => [row.id, row.input.title])),
      expected,
      'operation ' + i,
    )
  }
})

test('the collapsed composer cannot enter comparison until revealed and returns to open options', () => {
  const writing = { mode: 'pipeline', optionsOpen: false } as const
  assert.deepEqual(deliveryPanel(writing, 'compare'), writing)
  assert.deepEqual(deliveryPanel(writing, 'return'), writing)
  const open = deliveryPanel(writing, 'toggle')
  assert.deepEqual(open, { mode: 'pipeline', optionsOpen: true })
  assert.deepEqual(deliveryPanel(open, 'toggle'), writing)
  const comparing = deliveryPanel(open, 'compare')
  assert.deepEqual(comparing, { mode: 'compare', optionsOpen: false })
  assert.deepEqual(deliveryPanel(comparing, 'toggle'), comparing)
  assert.deepEqual(deliveryPanel(comparing, 'return'), { mode: 'returned', optionsOpen: true })
})
