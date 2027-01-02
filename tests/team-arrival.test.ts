import test from 'node:test'
import assert from 'node:assert/strict'
import { arrival } from '../src/team/arrival.ts'
test('only a direct append to a stable conversation animates', () => {
  const before = { scope: 'a', id: 'two' }
  const rows = ['one', 'two', 'three'].map((id) => ({ id }))
  assert.equal(arrival(before, 'a', rows).phase, 'appended')
  assert.equal(arrival(before, 'a', []).phase, 'empty')
  assert.equal(arrival(undefined, 'a', rows).phase, 'settled')
  assert.equal(arrival(before, 'b', rows).phase, 'settled')
  assert.equal(arrival(before, 'a', rows.slice(0, 2)).phase, 'settled')
  assert.equal(arrival(before, 'a', rows.slice(0, 1)).phase, 'settled')
  const burst = arrival(before, 'a', [...rows, { id: 'four' }])
  assert.deepEqual(burst.phase === 'appended' && burst.ids, ['three', 'four'])
  assert.equal(
    arrival(before, 'a', [...rows, ...['4', '5', '6', '7'].map((id) => ({ id }))]).phase,
    'settled',
  )
})
