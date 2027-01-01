import assert from 'node:assert/strict'
import test from 'node:test'
import { patchTask } from '../src/tasks/taskCollection.ts'
import type { Entry, Task } from '../src/tasks/types.ts'
import { pendingFailures, reviewEvidence } from '../src/transcript/reviewEvidence.ts'

const active: Task = {
  id: 1,
  title: 'Round discounts',
  repo: 'cart',
  branch: 'main',
  source: 'Codex',
  agent: 'Codex',
  seconds: 0,
  access: 'workspace-write',
  stage: 'Testing',
  job: 'job',
  following: true,
  entries: [],
}
const failure: Entry = {
  kind: 'tool',
  text: 'node --test cart.test.js',
  toolState: 'output-error',
  detail: 'five cents failed',
}
const entries: Entry[] = [
  { kind: 'status', sessionReview: 'reviewing', text: 'Review 1' },
  failure,
  { kind: 'status', sessionReview: 'correcting', text: 'Correcting' },
  { kind: 'status', sessionReview: 'reviewing', text: 'Review 2' },
  { ...failure, toolState: 'output-available', detail: 'five cents passed' },
  { kind: 'assistant', text: 'Verdict: PASS' },
  { kind: 'status', sessionReview: 'passed', text: 'Independent review passed' },
]
const [completed] = patchTask(
  [active],
  active.id,
  { entries, following: false, stage: 'Review', outcome: 'completed' },
  active.job,
  'checked',
)

test('a completed correction keeps both results without requesting a failure disposition', () => {
  assert.equal(completed.stage, 'Done')
  const evidence = reviewEvidence(completed, [])
  assert.deepEqual(
    evidence.map((e) => e.output),
    ['five cents failed', 'five cents passed'],
  )
  assert.equal(evidence[0].failed, true)
  assert.equal(pendingFailures(completed, evidence), 0)
})

test('manual review, missing review start and failed final probes retain the warning', () => {
  const variations: Partial<Task>[] = [
    { stage: 'Review' },
    { entries: entries.filter((e) => e.sessionReview !== 'reviewing') },
    { entries: entries.slice(0, -1) },
    { entries: entries.with(4, failure) },
    { outcome: 'stopped' },
    { following: true },
  ]
  for (const patch of variations) {
    const task = { ...completed, ...patch }
    assert.equal(pendingFailures(task, reviewEvidence(task, [])), 1)
  }
})
