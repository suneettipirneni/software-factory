import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import {
  readDeliveries,
  checkedStatus,
  historyTransition as step,
} from '../src/transcript/deliveryHistoryFlow.ts'
const pin = { source: 'a'.repeat(24), goal: randomUUID(), head: 'b'.repeat(40) }
const details = { ...pin, revision: 'c'.repeat(64), branch: 'fix/checkout', count: 2 }
const row = {
  ...details,
  attempt: randomUUID(),
  phase: 'staged',
  updated: 3,
  target: 'd'.repeat(24),
} as const
const other = { ...details, attempt: randomUUID(), phase: 'failed', updated: 2 } as const
const page = { ...pin, rows: [row, other] }
const rows = readDeliveries(pin, page)
const loading = step({ phase: 'closed' }, { type: 'show' })
const ready = step(loading, { type: 'received', rows })
const { attempt } = row

test('delivery history binds every row and rejects invalid order, duplicates and private fields', () => {
  assert.deepEqual(rows, page.rows)
  for (const fields of [{ head: 'a'.repeat(40) }, { goal: randomUUID() }, { source: row.target }]) {
    assert.throws(() => readDeliveries(pin, { ...page, ...fields }))
    assert.throws(() => readDeliveries(pin, { ...page, rows: [{ ...row, ...fields }] }))
  }
  for (const invalid of [
    [row, row],
    [other, row],
    [row, { ...other, updated: 3 }],
    [{ ...row, expected: row.revision }],
    [{ ...row, target: pin.source }],
    [{ ...other, target: row.target }],
    [{ ...row, updated: Number.MAX_SAFE_INTEGER }],
  ]) {
    assert.throws(() => readDeliveries(pin, { ...page, rows: invalid }))
  }
})
test('live checks cannot redirect to a different checkout or revive a historical attempt', () => {
  assert.equal(checkedStatus(rows[0], { row, status: 'changed' }), 'changed')
  for (const fields of [
    { attempt: randomUUID() },
    { branch: 'fix/other' },
    { target: 'f'.repeat(24) },
    { phase: 'created' },
    { updated: 4 },
    { revision: 'f'.repeat(64) },
  ])
    assert.throws(() => checkedStatus(rows[0], { row: { ...row, ...fields }, status: 'matches' }))
  assert.throws(() => checkedStatus(other, { row: other, status: 'matches' }))
  assert.throws(() => checkedStatus(rows[0], { row, status: 'staged' }))
})
test('loading and checking can be dismissed, refresh never carries a past match', () => {
  const closed = step(loading, { type: 'close' })
  assert.equal(step(closed, { type: 'received', rows }), closed)
  assert.equal(step(loading, { type: 'refresh' }), loading)
  assert.equal(step(ready, { type: 'open', attempt: other.attempt }), ready)
  const checking = step(ready, { type: 'check', attempt })
  assert.equal(step(checking, { type: 'open', attempt }), checking)
  assert.equal(step(checking, { type: 'refresh' }), checking)
  assert.equal(
    step(checking, { type: 'checked', attempt: other.attempt, status: 'matches' }),
    checking,
  )
  const result = { type: 'checked', attempt, status: 'matches' } as const
  assert.deepEqual(step(step(checking, { type: 'close' }), result), closed)
  const matched = step(checking, result)
  assert.deepEqual(matched, { ...ready, attempts: { [attempt]: 'matches' } })
  assert.deepEqual(step(matched, { type: 'refresh' }), loading)
  const failure = step(loading, { type: 'failed', message: 'Offline' })
  assert.deepEqual(step(failure, { type: 'refresh' }), loading)
})
test('unavailable blocks Open until explicit recheck, a failed switch never erases history', () => {
  const opening = step(ready, { type: 'open', attempt })
  const locked = step(opening, { type: 'checked', attempt, status: 'unavailable' })
  assert.equal(step(locked, { type: 'open', attempt }), locked)
  const outage = step(step(locked, { type: 'check', attempt }), {
    type: 'failed',
    message: 'Offline',
  })
  assert.equal(step(outage, { type: 'open', attempt }), outage)
  const changed = step(step(locked, { type: 'check', attempt }), {
    type: 'checked',
    attempt,
    status: 'changed',
  })
  const retry = step(changed, { type: 'open', attempt })
  assert.deepEqual(retry, opening)
  assert.deepEqual(step(retry, { type: 'failed', message: 'Offline' }), {
    ...ready,
    error: 'Offline',
  })
})
