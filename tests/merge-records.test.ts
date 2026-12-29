import test from 'node:test'
import assert from 'node:assert/strict'
import { planMerge } from '../src/workspace/mergeRecords.ts'

test('independent changes preserve untouched records and remote insertions', () => {
  const x = { id: 1, name: 'first' },
    y = { id: 2, name: 'second' },
    z = { id: 3, name: 'new' }
  const mine = { ...x, name: 'local' },
    remote = { ...y, name: 'other' }
  assert.deepEqual(planMerge('tasks', [x, y], [mine, y], [z, x, remote]), {
    phase: 'mergeable',
    rows: [z, mine, remote],
    local: 1,
    remote: 2,
  })
})
test('overlap, missing records, duplicate IDs and single-value preferences always require review', () => {
  const row = { id: 'check', body: 'draft' }
  const updated = { id: 'check', body: 'new' }
  for (const version of [
    planMerge('team', [], [row], [updated]),
    planMerge('library', [row], [], [updated]),
    planMerge('team', [], [row, row], [row]),
    planMerge('preferences', ['Factory'], ['Kitchen'], ['Office']),
    planMerge('projects', ['A'], ['A', 'B'], ['C']),
    planMerge('tasks', [], [{}], []),
  ])
    assert.equal(version.phase, 'manual')
})
