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
  const { delivery, steps, rows } = reviewFixture()
  const { demoRevision, demoMoment, correctionFor } =
    await import('../src/transcript/demoFeedback.ts')
  const note = {
    goal: { ...delivery, budget: 3 },
    task: rows[4],
    file: demo,
    at: 61.125,
    text: ' Show the total ',
  }
  const plan = demoRevision(note, rows)
  assert.equal(plan?.request.job, rows[4].job)
  assert.ok(plan?.request.guidance.endsWith(plan.patch.feedback))
  assert.match(plan!.patch.feedback, /SF-1 · 01:01.125/)
  const content = plan!.patch.feedback
  const moment = demoMoment(delivery, steps[4], content, rows)
  assert.equal(moment?.at, 61.125)
  assert.equal(moment?.text, 'Show the total')
  assert.equal(moment?.source, rows[0])
  const guide = {
    revision: true,
    index: 0,
    thread: 'goal',
    job: steps[4].job,
    receipt: 'note',
    created: 1,
  } as const
  const next: Goal = { ...delivery, cycle: 3, feedback: [plan!.request.guidance], guides: [guide] }
  const label = 'Verify all changes requested on SF-5 · Cycle 2'
  const correction = correctionFor(next, 1, label, rows)
  assert.equal(correction?.text, 'SF-1 · 01:01.125\nShow the total')
  assert.deepEqual(correction?.moment, moment)
  assert.equal(correctionFor(next, 1, label)?.moment, undefined)
  assert.equal(correctionFor(next, 1, label + ' edited', rows), undefined)
  assert.equal(correctionFor(next, 0, label, rows), undefined)
  assert.equal(correctionFor({ ...next, guides: [guide, guide] }, 1, label, rows), undefined)
  assert.equal(correctionFor({ ...next, feedback: [content] }, 1, label, rows), undefined)
  assert.equal(correctionFor({ ...next, steps: [...steps, steps[4]] }, 1, label, rows), undefined)

  assert.equal(demoMoment(delivery, steps[4], content, rows.slice(1)), undefined)
  assert.equal(demoMoment(delivery, steps[4], content.replace('SF-1', 'SF-99'), rows), undefined)
  assert.equal(
    demoMoment(delivery, steps[4], content.replace(demo.id, crypto.randomUUID()), rows),
    undefined,
  )
  assert.equal(demoMoment(delivery, steps[1], content, rows), undefined)
  assert.equal(plan?.patch.decision, 'Changes requested')
  for (const change of [
    { goal: { ...delivery, budget: 2 } },
    { file: { ...demo, job: 'stale' } },
    { at: NaN },
    { task: { ...rows[4] } },
    { text: ' ' },
  ])
    assert.equal(demoRevision({ ...note, ...change }, rows), undefined)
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

test('demo feedback captures one playback position, preserves rejected text and ignores stale decisions', async () => {
  const { feedbackTransition: move, timecode } = await import('../src/transcript/demoFeedback.ts')
  const idle = { phase: 'idle' } as const
  for (const at of [-1, NaN, Infinity]) assert.equal(move(idle, { type: 'open', at }), idle)
  const open = move(idle, { type: 'open', at: 63.125 })
  assert.equal(timecode(63.125), '01:03.125')
  assert.equal(move(open, { type: 'send' }), open)
  assert.equal(move(open, { type: 'open', at: 1 }), open)
  for (const text of ['  ', 'a'.repeat(3001)]) {
    const invalid = move(open, { type: 'edit', text })
    assert.equal(move(invalid, { type: 'send' }), invalid)
  }
  const draft = move(open, { type: 'edit', text: 'Correct the subtotal' })
  assert.deepEqual(move(draft, { type: 'cancel' }), idle)
  const sending = move(draft, { type: 'send' })
  assert.equal(sending.phase, 'sending')
  assert.equal(move(sending, { type: 'cancel' }), sending)
  assert.equal(move(sending, { type: 'send' }), sending)
  assert.deepEqual(move(sending, { type: 'failed' }), draft)
  assert.deepEqual(move(sending, { type: 'confirmed' }), idle)
  assert.equal(move(draft, { type: 'confirmed' }), draft)
})

function reviewFixture() {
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

  return { steps, delivery, rows }
}

test('a Team correction binds to one untouched visual review and respects the current budget', async () => {
  const { threadRevision } = await import('../src/team/threadRevision.ts')
  const { delivery, rows } = reviewFixture()
  const goal = { ...delivery, budget: 3 }
  const task = rows.at(-1)!
  const note = { goal, task, text: '  Check tax after discount.  ' }
  const plan = threadRevision(note, rows)
  assert.equal(plan?.request.job, task.job)
  assert.equal(
    plan?.request.guidance,
    'Changes requested on SF-5 · Cycle 2\nCheck tax after discount.',
  )
  assert.deepEqual(plan?.patch, {
    feedback: 'Check tax after discount.',
    decision: 'Changes requested',
  })
  for (const change of [
    { goal: { ...goal, budget: 2 } },
    { goal: { ...goal, reviewBuilders: true } },
    { goal: { ...goal, status: 'paused' as const } },
    { goal: { ...goal, steps: [...goal.steps, goal.steps[4]] } },
    { goal: { ...goal, repo: 'other' } },
    { task: { ...task } },
    { text: ' ' },
    { text: 'x'.repeat(3001) },
  ])
    assert.equal(threadRevision({ ...note, ...change }, rows), undefined)
  assert.equal(threadRevision(note, [...rows, task]), undefined)
  for (const patch of [
    { feedback: 'draft' },
    { decision: 'Approved' as const },
    { following: true },
    { requires: [12] },
    { goalCycle: 1 },
  ]) {
    const changed = { ...task, ...patch }
    assert.equal(
      threadRevision({ ...note, task: changed }, [...rows.slice(0, -1), changed]),
      undefined,
    )
  }
})
