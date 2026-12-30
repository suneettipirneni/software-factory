import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assignmentOrigin, assignmentFor } from '../src/goals/assignment.ts'
import { operatorGuidance } from '../server/codex/guidance.ts'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import { reviewHeading } from '../shared/reviewRevision.ts'

function fixture(revision = false) {
  const first = {
    job: 'review',
    id: 30,
    agent: 'Vera',
    role: 'Reviewer',
    cycle: 1,
    outcome: 'completed',
  } as Step
  const goal = {
    repo: 'shop',
    id: 'cart',
    feedback: [(revision ? reviewHeading(30, 1) : '') + 'Fix rounding'],
    guides: [
      {
        job: 'review',
        receipt: 'proof',
        thread: 'goal',
        index: 0,
        created: 10,
        ...(revision ? { revision: true } : { retry: true }),
      },
    ],
    steps: [first],
    cycle: 2,
    checks: ['Exact'],
  } as Goal
  const guidance = operatorGuidance(goal)
  const builder = {
    job: 'build',
    id: 31,
    agent: 'Mira',
    role: 'Builder',
    cycle: 2,
    prompt: guidance.lines.join('\n'),
    guidanceRange: guidance.range,
    directionReceipt: guidance.direction,
  } as Step
  goal.steps.push(builder)
  return { goal, builder }
}

test('only the first brief after a guided retry or revision credits the operator', () => {
  for (const revision of [false, true]) {
    const { goal, builder } = fixture(revision)
    assert.deepEqual(assignmentOrigin(goal, 1), {
      kind: revision ? 'revision' : 'retry',
      from: 'You',
      text: 'Fix rounding',
    })
    const later = operatorGuidance(goal)
    assert.ok(later.lines.some((l) => l.includes('Fix rounding')))
    assert.equal(later.direction, undefined)
    goal.steps.push({ ...builder, job: 'test', id: 32, role: 'Tester' })
    assert.deepEqual(assignmentOrigin(goal, 2), { kind: 'agent', from: 'Mira' })
  }
})
test('ordinary notes, omitted instructions and stale or ambiguous receipts never claim a retry', () => {
  const { goal, builder } = fixture()
  builder.directionReceipt = 'other'
  assert.equal(assignmentOrigin(goal, 1).kind, 'agent')
  builder.directionReceipt = 'proof'
  builder.guidanceRange = [1, 1]
  assert.equal(assignmentOrigin(goal, 1).kind, 'agent')
  builder.guidanceRange = [0, 1]
  const guide = goal.guides![0]
  goal.guides!.push({ ...guide })
  assert.equal(assignmentOrigin(goal, 1).kind, 'agent')
  goal.guides!.pop()
  goal.steps.pop()
  goal.feedback.push(...Array(6).fill('x'.repeat(4000)))
  assert.equal(operatorGuidance(goal).direction, undefined)
  goal.feedback.splice(1)
  delete guide.retry
  assert.equal(operatorGuidance(goal).direction, undefined)
})
test('overview requires a unique transcript and the original issued prompt', () => {
  const { goal, builder } = fixture()
  const task = {
    job: builder.job,
    id: builder.id,
    goal: goal.id,
    repo: goal.repo,
    goalRole: 'Builder',
    goalCycle: 2,
    source: 'Codex',
    entries: [{ kind: 'user', text: builder.prompt }],
  } as Task
  assert.equal(assignmentFor(task, [goal], [task])?.checks, 1)
  assert.equal(assignmentFor(task, [goal], [task, { ...task }]), undefined)
  assert.equal(assignmentFor(task, [goal, goal], [task]), undefined)
  task.entries[0].text = 'different'
  assert.equal(assignmentFor(task, [goal], [task]), undefined)
})

test('a historical handoff keeps the next recipient but removes a stale or ambiguous session link', () => {
  const { goal, builder } = fixture()
  const first = goal.steps[0]
  first.prompt = 'Audit'
  first.commands = ['private command']
  first.files = ['internal filename']
  const row = (step: Step) =>
    ({
      job: step.job,
      id: step.id,
      repo: goal.repo,
      goal: goal.id,
      goalRole: step.role,
      goalCycle: step.cycle,
      source: 'Codex',
      entries: [{ kind: 'user', text: step.prompt }],
    }) as Task
  const current = row(first)
  const next = row(builder)
  const read = (...tasks: Task[]) => assignmentFor(current, [goal], [current, ...tasks])
  assert.deepEqual(read(next)?.next, { name: 'Mira', id: 31 })
  assert.equal(assignmentFor(next, [goal], [current, next])?.evidence, '1 command · 1 file')
  for (const records of [
    [],
    [next, next],
    [{ ...next, job: 'changed' }],
    [{ ...next, repo: 'other' }],
    [{ ...next, goalCycle: 9 }],
  ]) {
    assert.deepEqual(read(...records)?.next, { name: 'Mira', id: undefined })
  }
})

test('only an unambiguous same-slot retry credits the operator for a cancelled assignment', () => {
  const { goal, builder } = fixture()
  goal.steps = [
    { ...builder, id: 1, slot: 2, job: 'old', outcome: 'stopped', cancellation: 'cancelled' },
    { ...builder, slot: 2 },
  ]
  assert.deepEqual(assignmentOrigin(goal, 1), { kind: 'restart', from: 'You' })
  for (const change of [
    { slot: 3 },
    { cycle: 3 },
    { job: 'old' },
    { id: 1 },
    { role: 'Tester' as const },
  ]) {
    goal.steps[1] = { ...builder, slot: 2, ...change }
    assert.equal(assignmentOrigin(goal, 1).kind, 'agent')
  }
})
