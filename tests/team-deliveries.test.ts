import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import {
  checkedTeamStatus,
  historyTransition as step,
  readTeamDeliveries,
} from '../src/transcript/deliveryHistoryFlow.ts'
import { shareDelivery, teamDeliveryRequest } from '../shared/teamDeliveries.ts'

const source = 'a'.repeat(24)
const pin = {
  project: 'local/source',
  id: randomUUID(),
  root: 'branch-123',
  target: 'b'.repeat(24),
  head: 'c'.repeat(40),
  revision: 'd'.repeat(64),
}
const row = shareDelivery({
  attempt: randomUUID(),
  goal: randomUUID(),
  source: pin.target,
  expected: 'e'.repeat(64),
  target: 'f'.repeat(24),
  phase: 'staged',
  count: 2,
  updated: 100,
  revision: pin.revision,
  head: pin.head,
  branch: 'delivery/discount',
})
const page = { pin, rows: [row] }
const checked = { pin, row, status: 'matches' }
const [parsed] = readTeamDeliveries(pin, source, page)

test('Team list and check bind the same original discussion, checkout, commit and approval', () => {
  assert.equal(checkedTeamStatus(pin, parsed, checked), 'matches')
  for (const edits of [
    { project: 'local/other' },
    { root: 'another' },
    { id: randomUUID() },
    { target: '9'.repeat(24) },
    { revision: '9'.repeat(64) },
    { head: '9'.repeat(40) },
  ]) {
    const other = { ...pin, ...edits }
    assert.throws(() => readTeamDeliveries(other, source, page))
    assert.throws(() => checkedTeamStatus(other, parsed, checked))
  }
  for (const edits of [
    { updated: 101 },
    { phase: 'created' },
    { target: '9'.repeat(24) },
    { branch: 'other' },
    { count: 1 },
    { attempt: randomUUID() },
  ])
    assert.throws(() => checkedTeamStatus(pin, parsed, { ...checked, row: { ...row, ...edits } }))
})

test('Team only accepts a bounded, ordered, redacted delivery window', () => {
  for (const field of ['expected', 'source', 'goal', 'path', 'patch']) {
    assert.equal(field in row, false)
    assert.throws(() =>
      readTeamDeliveries(pin, source, { pin, rows: [{ ...row, [field]: 'private' }] }),
    )
    assert.equal(
      teamDeliveryRequest.safeParse({ ...pin, action: 'list', [field]: 'override' }).success,
      false,
    )
  }
  const rows = Array.from({ length: 51 }, (_, i) => ({
    ...row,
    updated: 100 - i,
    attempt: randomUUID(),
  }))
  assert.equal(readTeamDeliveries(pin, source, { pin, rows: rows.slice(0, 50) }).length, 50)
  for (const invalid of [
    [],
    rows,
    [row, { ...row, attempt: row.attempt.toUpperCase(), updated: 99 }],
    [rows[1], row],
    [row, rows[0]],
    [{ ...row, target: pin.target }],
    [{ ...row, target: source }],
    [{ ...row, head: 'a'.repeat(40) }],
    [{ ...row, revision: 'a'.repeat(64) }],
  ]) {
    assert.throws(() => readTeamDeliveries(pin, source, { pin, rows: invalid }))
  }
  assert.throws(() => readTeamDeliveries(pin, pin.target, page))
})

test('a stale Team verification clears all destinations until retry and ignores late navigation', () => {
  const ready = step({ phase: 'loading' }, { type: 'received', rows: [parsed] })
  const opening = step(ready, { type: 'open', attempt: row.attempt })
  const failed = step(opening, { type: 'failed', invalidate: true, message: 'Retry' })
  assert.deepEqual(failed, { phase: 'failed', message: 'Retry' })
  const late = { type: 'checked', attempt: row.attempt, status: 'matches' } as const
  assert.equal(step(failed, late), failed)
  const closed = step(opening, { type: 'close' })
  assert.equal(step(closed, late), closed)
  assert.deepEqual(step(failed, { type: 'refresh' }), { phase: 'loading' })
})
