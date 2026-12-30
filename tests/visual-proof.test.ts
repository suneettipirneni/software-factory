import assert from 'node:assert/strict'
import test from 'node:test'
import type { Goal, Step } from '../shared/loops.ts'
import { visualProof, type VisualDecision } from '../shared/visualProof.ts'
import { patchTask } from '../src/tasks/taskCollection.ts'
import type { Task } from '../src/tasks/types.ts'

const demo = {
  job: 'build',
  id: crypto.randomUUID(),
  name: 'cart.MP4',
  bytes: 15,
  created: 1,
  caption: 'Empty cart',
}
const step: Step = {
  job: demo.job,
  id: 1,
  role: 'Builder',
  cycle: 2,
  started: 1,
  failed: 0,
  commands: [],
  files: [],
  prompt: '',
  outcome: 'completed',
  artifacts: [demo],
}
const goal = { cycle: 2, steps: [step], visualReview: true } as Goal
const confirmation: VisualDecision = { kind: 'recording', job: step.job, file: demo.id }
test('visual confirmation cannot follow a renamed, ambiguous, foreign or earlier recording', () => {
  assert.equal(visualProof(goal).phase, 'pending')
  assert.equal(visualProof({ ...goal, visualReview: undefined }, confirmation).phase, 'off')
  assert.equal(visualProof(goal, confirmation).phase, 'confirmed')
  for (const patch of [
    { role: 'Tester' },
    { cycle: 1 },
    { job: 'other' },
    { outcome: 'failed' },
    { artifacts: [demo, demo] },
    { artifacts: [{ ...demo, bytes: 0 }] },
    { artifacts: [{ ...demo, name: 'demo.mp4.txt' }] },
  ] as Partial<Step>[]) {
    assert.equal(
      visualProof({ ...goal, steps: [{ ...step, ...patch }] }, confirmation).phase,
      'pending',
    )
  }
  assert.equal(visualProof(goal, { ...confirmation, file: crypto.randomUUID() }).phase, 'pending')
  assert.equal(visualProof(goal, { kind: 'alternative', reason: ' ' }).phase, 'pending')
  assert.equal(
    visualProof(goal, { kind: 'alternative', reason: 'Checked in browser' }).phase,
    'alternative',
  )
})
test('a retained decision keeps its confirmation, while reopening requires a new check', () => {
  const row = { id: 1, decision: 'Approved', visualDecision: confirmation } as Task
  assert.equal(patchTask([row], 1, { seconds: 10 })[0].visualDecision, confirmation)
  assert.equal(patchTask([row], 1, { decision: undefined })[0].visualDecision, undefined)
})
