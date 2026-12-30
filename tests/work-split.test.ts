import assert from 'node:assert/strict'
import test from 'node:test'
import { workSplit } from '../shared/workSplit.ts'

const plan = [
  'Builder: clamp the discount',
  'Behavior [1, 2]: reproduce the negative charge',
  'Boundaries [3]: check zero and equality',
  'Regression [2]: preserve ordinary coupons',
  'Reviewer: inspect checkout and rerun cases',
]

test('the three independent testers can share checks without losing their specific focus', () => {
  const split = workSplit(plan, 3)
  assert.equal(split.phase, 'assigned')
  if (split.phase === 'assigned')
    assert.deepEqual(
      split.duties.map((d) => d.checks),
      [[1, 2, 3], [1, 2], [3], [2], [1, 2, 3]],
    )
  assert.equal(workSplit(plan, 4).phase, 'invalid')
  assert.equal(
    workSplit(plan.with(1, 'Behavior [all]: exercise all examples'), 12).phase,
    'assigned',
  )
})

test('role confusion, repeated work, invented criteria and unsupported instructions are rejected', () => {
  for (const tasks of [
    plan.slice(1),
    [...plan, plan[0]],
    plan.toReversed(),
    plan.with(0, 'Builder [1]: edit the price'),
    plan.with(1, 'Behavior: verify tax'),
    plan.with(1, 'Behavior [1,1]: verify tax'),
    plan.with(1, 'Behavior [1,4]: verify tax'),
    plan.with(1, 'Behavior [0]: verify tax'),
    plan
      .with(1, 'Behavior [1]: REPRODUCE  the negative charge.')
      .with(3, 'Regression [2]: reproduce the negative charge'),
    plan.with(2, 'Boundaries [3]: verify\u202e totals'),
    plan.with(2, 'Boundaries [3]: ' + 'x'.repeat(301)),
    plan.with(4, 'Reviewer: …'),
  ])
    assert.equal(workSplit(tasks, 3).phase, 'invalid', tasks.join('\n'))
})
