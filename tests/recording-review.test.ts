import assert from 'node:assert/strict'
import test from 'node:test'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import {
  reviewDestinations,
  attachmentTransition as move,
} from '../src/workspace/recordingReview.ts'

const step = { id: 5, job: 'job', cycle: 2, outcome: 'completed', role: 'Reviewer' } as Step
const goal = {
  id: 'g',
  title: 'Checkout',
  repo: 'app',
  status: 'review',
  cycle: 2,
  visualReview: true,
  steps: [step],
} as Goal
const task = {
  id: 5,
  job: 'job',
  repo: 'app',
  goal: 'g',
  goalRole: 'Reviewer',
  goalCycle: 2,
  source: 'Codex',
  stage: 'Review',
  outcome: 'completed',
} as Task
const destinations = (goals = [goal], tasks = [task]) =>
  reviewDestinations({ project: 'app', goals, tasks })

test('only the exact open visual delivery in this project can receive a browser clip', () => {
  const [row] = destinations()
  assert.deepEqual(row.target, { repo: 'app', goal: 'g', source: 5, job: 'job' })
  assert.equal(row.task, task)
  for (const change of [
    { goal: 'other' },
    { goalCycle: 1 },
    { goalRole: 'Tester' },
    { job: 'new' },
    { id: 6 },
    { source: 'Local' },
    { repo: 'other' },
    { decision: 'Approved' },
    { decision: 'Changes requested' },
    { outcome: 'running' },
    { stage: 'Done' },
    { side: true },
    { following: true },
  ] as Partial<Task>[])
    assert.deepEqual(destinations([goal], [{ ...task, ...change }]), [])
  for (const change of [
    { status: 'running' },
    { repo: 'other' },
    { visualReview: false },
    { cycle: 3 },
    { steps: [] },
    { steps: [{ ...step, role: 'Builder' }] },
    { steps: [{ ...step, outcome: 'failed' }] },
    { steps: [{ ...step }, step] },
  ] as Partial<Goal>[])
    assert.deepEqual(destinations([{ ...goal, ...change }]), [])
  assert.deepEqual(destinations([goal, { ...goal }]), [])
  assert.deepEqual(destinations([goal, goal]), [])
  assert.deepEqual(destinations([goal], [task, { ...task, repo: 'other' }]), [])
  const other = { ...step, id: 6, job: 'other' }
  const sameTitles = destinations(
    [goal, { ...goal, id: 'second', steps: [other] }],
    [task, { ...task, id: 6, job: 'other', goal: 'second' }],
  )
  assert.equal(sameTitles.length, 2)
  assert.notEqual(sameTitles[0].key, sameTitles[1].key)
})

test('a cancelled send or an earlier acknowledgement cannot open or redirect a review', () => {
  const idle = { phase: 'idle' } as const
  const send = { type: 'send', attempt: 1, key: 'one' } as const
  assert.equal(move(idle, send), idle)
  const choose = move(idle, { type: 'choose' })
  const sending = move(choose, send)
  assert.equal(move(sending, send), sending)
  const cancel = move(sending, { type: 'cancel' })
  assert.deepEqual(cancel, idle)
  assert.equal(move(cancel, { type: 'saved', attempt: 1 }), cancel)
  const failed = move(sending, { type: 'fail', attempt: 1, message: 'Offline' })
  assert.equal(failed.phase, 'failed')
  assert.equal(move(failed, { ...send, key: 'other' }), failed)
  const retry = move(failed, { ...send, attempt: 2 })
  assert.equal(move(retry, { type: 'saved', attempt: 1 }), retry)
  assert.equal(move(retry, { type: 'fail', attempt: 1, message: 'stale' }), retry)
  const saved = move(retry, { type: 'saved', attempt: 2 })
  assert.deepEqual(saved, { phase: 'saved', key: 'one' })
  assert.equal(move(saved, send), saved)
})
