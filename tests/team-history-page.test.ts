import assert from 'node:assert/strict'
import test from 'node:test'
import { historyPage, openHistory, pageStart } from '../src/team/historyPage.ts'

function channel(count: number) {
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1) }))
}

test('live updates stay bounded at the tail, scrolling back retains the same first message', () => {
  const rows = channel(100)
  let page = openHistory(rows)
  const act = (event: 'follow' | 'reveal' | 'reconcile') => {
    page = historyPage(rows, page, pageStart(rows, page), event)
    return rows.slice(pageStart(rows, page)).map((row) => Number(row.id))
  }
  assert.equal(act('follow')[0], 53)
  rows.push(...channel(148).slice(100))
  assert.deepEqual(
    act('follow'),
    Array.from({ length: 48 }, (_, i) => i + 101),
  )
  assert.equal(act('reveal')[0], 53)
  rows.push(...channel(250).slice(148))
  assert.equal(act('follow')[0], 53)
  rows.splice(52, 1)
  assert.equal(act('reconcile')[0], 1)
  const first = page
  act('reveal')
  assert.strictEqual(page, first)
})

test('seed 1729: earlier pages and live arrivals preserve a contiguous, ordered journal suffix', () => {
  let seed = 1729
  const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)
  for (const size of [0, 1, 47, 48, 49, 95, 96, 97, 250]) {
    const rows = channel(size)
    let page = openHistory(rows)
    for (let step = 0; step < 80; step++) {
      const before = rows.slice(pageStart(rows, page))
      const event = (['follow', 'reveal', 'reconcile'] as const)[draw() % 3]
      for (let i = draw() % 5; i > 0; i--) rows.push({ id: String(rows.length + 1) })
      page = historyPage(rows, page, pageStart(rows, page), event)
      const visible = rows.slice(pageStart(rows, page))
      const trace = JSON.stringify({ seed: 1729, size, step, event })
      assert.deepEqual(visible.at(-1), rows.at(-1), trace)
      assert.equal(new Set(visible).size, visible.length, trace)
      if (before.length && (page.phase === 'reading' || event !== 'follow'))
        assert.ok(visible.includes(before[0]), trace)
      if (event === 'follow' && page.phase === 'recent') assert.ok(visible.length < 96, trace)
      assert.deepEqual(
        visible.map((row) => Number(row.id)),
        Array.from({ length: visible.length }, (_, i) => rows.length - visible.length + i + 1),
        trace,
      )
    }
  }
})
