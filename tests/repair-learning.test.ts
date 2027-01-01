import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cover,
  experiment,
  experimentBrief,
  retain,
  planExperiments,
  priorObservations,
} from '../server/production/repairLearning.ts'
import type { RepairHistory } from '../shared/production/candidates.ts'

const model = {
  invariant: 'A committed edit followed by a retry must not duplicate the draft.',
  factors: [
    { name: 'reply', values: ['lost', 'missing row', 'HTTP 503', 'normal'] },
    { name: 'order', values: ['first desk', 'second desk'] },
    { name: 'refresh', values: ['before commit', 'after commit'] },
    { name: 'retry', values: ['edited', 'same'] },
    { name: 'peer', values: ['unchanged', 'updated', 'deleted'] },
  ],
}
test('all two- and three-way interactions get a proposed test, including the control', () => {
  for (const level of [2, 3] as const) {
    const { samples, total } = cover(model, level)
    let expected = 0
    const factors = model.factors
    for (let a = 0; a < factors.length; a++)
      for (let b = a + 1; b < factors.length; b++) {
        const count = factors[a].values.length * factors[b].values.length
        if (level === 2) {
          assert.equal(new Set(samples.map((x) => [x[a], x[b]].join())).size, count)
          expected += count
        } else
          for (let c = b + 1; c < factors.length; c++) {
            const size = count * factors[c].values.length
            assert.equal(new Set(samples.map((x) => [x[a], x[b], x[c]].join())).size, size)
            expected += size
          }
      }
    assert.equal(total, expected)
    assert.ok(samples.length < 96)
    assert.deepEqual(samples, cover(model, level).samples)
  }
})
test('a recurring invariant broadens the planned checks after restoration without manufacturing a pass', () => {
  const first = retain(undefined, [{ copy: 'A', reason: 'Lost reply duplicates the draft.' }])!
  const planned = planExperiments(first, model)
  const restored: RepairHistory = JSON.parse(JSON.stringify(planned))
  const again = planExperiments(restored, { ...model, factors: model.factors.slice().reverse() })
  assert.equal(planned.strength, 2)
  assert.equal(again.strength, 3)
  assert.match(experimentBrief(again), /not execution evidence/)
  assert.equal(planExperiments(again, { ...model, factors: model.factors.slice(0, 2) }).strength, 2)
  assert.equal('approval' in again, false)
})
test('keep original and recent reports through churn, without manager instructions or invalid factors', () => {
  let history = retain(undefined, [{ copy: 'A', reason: 'Original' }])!
  for (let i = 0; i < 30; i++)
    history = retain(history, ['Advice', { copy: 'B', reason: 'Retry ' + i }])!
  assert.equal(history.entries.length, 8)
  assert.equal(history.entries[0].reason, 'Original')
  assert.equal(history.entries.at(-1)?.reason, 'Retry 29')
  assert.equal(
    experiment.safeParse({ ...model, factors: [model.factors[0], model.factors[0]] }).success,
    false,
  )
  assert.equal(
    experiment.safeParse({ ...model, factors: model.factors.concat(model.factors) }).success,
    false,
  )
  assert.equal(experiment.safeParse({ ...model, command: 'untrusted' }).success, false)
})

test('changing the invariant resets coverage and current observations are not duplicated', () => {
  const item = { copy: 'A' as const, reason: 'Failure in an unrelated control.' }
  const planned = planExperiments(retain(undefined, [item])!, model)
  assert.equal(
    planExperiments(planned, {
      ...model,
      invariant: 'Another requirement sharing all five factors.',
    }).strength,
    2,
  )
  assert.deepEqual(priorObservations(planned, [item]), [])
})
