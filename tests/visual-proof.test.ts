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
const goal = { checks: ['Cart total'], cycle: 2, steps: [step], visualReview: true } as Goal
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

test('check coverage needs exact current criteria and distinct sources for operator and Builder', () => {
  const reviewer: Step = { ...step, role: 'Reviewer', id: 2, job: 'final', artifacts: [] }
  const current = {
    ...goal,
    checks: ['Cart total', 'Empty cart', 'Discount'],
    steps: [step, reviewer],
  }
  const clip = { ...demo, id: crypto.randomUUID(), job: 'final', name: 'Operator clip 1.webm' }
  const decision: VisualDecision = {
    kind: 'coverage',
    reviewer: 'final',
    rows: [
      { text: 'Cart total', evidence: confirmation },
      { text: 'Empty cart', evidence: { kind: 'operator', job: 'final', file: clip.id } },
      {
        text: 'Discount',
        evidence: { kind: 'alternative', reason: 'Checked the subtotal manually.' },
      },
    ],
  }
  const verify = (d: VisualDecision, files = [clip]) => visualProof(current, d, files).phase
  assert.equal(verify(decision), 'covered')
  assert.equal(verify(decision, []), 'pending')
  assert.equal(verify(decision, [clip, clip]), 'pending')
  assert.equal(verify({ ...decision, reviewer: 'other' }), 'pending')
  assert.equal(verify({ ...decision, rows: decision.rows.slice(0, -1) }), 'pending')
  assert.equal(verify({ ...decision, rows: decision.rows.toReversed() }), 'pending')
  for (const evidence of [
    undefined,
    { kind: 'alternative', reason: ' ' },
    { kind: 'recording', file: clip.id, job: 'final' },
    { kind: 'operator', file: demo.id, job: demo.job },
  ] as const) {
    const rows: typeof decision.rows = decision.rows.map((row, i) =>
      i === 1 ? { ...row, evidence } : row,
    )
    assert.equal(verify({ ...decision, rows }), 'pending')
  }
})

test('inline approval binds the playing demo to one current, untouched, fully loaded delivery', async () => {
  const { demoReview } = await import('../src/transcript/demoReview.ts')
  const steps: Step[] = [{ ...step, slot: 1 }]
  for (const slot of [2, 3, 4, 5]) {
    steps.push({
      ...step,
      artifacts: [],
      slot,
      id: slot,
      job: 'job-' + slot,
      role: slot === 5 ? 'Reviewer' : 'Tester',
      summary: 'VERDICT: PASS',
      criteria: [{ state: 'pass', evidence: 'zero total' }],
      verification: { state: 'checked', reason: 'passed' },
    })
  }
  const delivery: Goal = {
    ...goal,
    id: 'delivery',
    repo: 'shop',
    factoryFlow: 'automatic-v1',
    status: 'review',
    feedback: [],
    steps,
  }
  const rows = steps.map(
    (s) =>
      ({
        id: s.id,
        job: s.job,
        goal: delivery.id,
        repo: delivery.repo,
        goalRole: s.role,
        goalCycle: s.cycle,
        stage: 'Review',
        outcome: 'completed',
        source: 'Codex',
        base: 1,
        acceptance: [{ text: 'Cart total', done: false }],
        entries: [
          { kind: 'user', text: 'check' },
          ...(s.role === 'Builder' ? [{ kind: 'tool', text: demo.name, artifact: demo }] : []),
        ],
      }) as Task,
  )
  const result = demoReview(delivery, rows, demo)
  assert.equal(result?.task, rows[4])
  assert.deepEqual(result?.signoff.visualDecision, confirmation)
  assert.deepEqual(result?.signoff.acceptance, [{ text: 'Cart total', done: true }])
  assert.match(result!.signoff.evidence, /zero total/)
  for (const file of [
    { ...demo, job: 'foreign' },
    { ...demo, id: crypto.randomUUID() },
    { ...demo, caption: 'altered' },
    { ...demo, created: 2 },
  ])
    assert.equal(demoReview(delivery, rows, file), undefined)
  for (const patch of [
    { feedback: 'revise' },
    { following: true },
    { goalCycle: 1 },
    { requires: [12] },
    { side: true },
    { decision: 'Approved' },
  ] as Partial<Task>[])
    assert.equal(
      demoReview(delivery, [...rows.slice(0, -1), { ...rows[4], ...patch }], demo),
      undefined,
    )
  for (const tasks of [
    rows.slice(1),
    [...rows, rows[4]],
    rows.filter((r) => r.id !== 3),
    [{ ...rows[0], entries: [] }, ...rows.slice(1)],
    [{ ...rows[0], repo: 'other' }, ...rows.slice(1)],
  ])
    assert.equal(demoReview(delivery, tasks, demo), undefined)
  assert.equal(demoReview({ ...delivery, cycle: 3 }, rows, demo), undefined)
  assert.equal(
    demoReview(
      {
        ...delivery,
        steps: [
          { ...steps[0], artifacts: [demo, { ...demo, id: crypto.randomUUID() }] },
          ...steps.slice(1),
        ],
      },
      rows,
      demo,
    ),
    undefined,
  )
})
