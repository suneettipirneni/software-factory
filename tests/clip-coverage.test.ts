import test from 'node:test'
import assert from 'node:assert/strict'
import { artifactInput } from '../shared/artifacts.ts'
import type { Goal, Step } from '../shared/loops.ts'
import { visualProof, type VisualDecision } from '../shared/visualProof.ts'
import { clipPlan, selectCoverage } from '../src/transcript/clipCoverage.ts'
import { collectSample, sampleBrief } from '../server/codex/workSamples.ts'

const file = {
  name: 'cart.webm',
  id: crypto.randomUUID(),
  job: 'builder',
  caption: 'Totals',
  created: 10,
  bytes: 100,
  checks: [1, 3],
}
const operator = { ...file, id: crypto.randomUUID(), job: 'reviewer' }
const goal = {
  cycle: 2,
  visualReview: true,
  checks: ['Subtotal', 'Empty', 'Tax'],
  steps: [
    { role: 'Builder', outcome: 'completed', cycle: 2, job: file.job, artifacts: [file] },
    { role: 'Reviewer', cycle: 2, job: operator.job },
  ],
} as Goal
const saved: VisualDecision = {
  kind: 'coverage',
  reviewer: 'reviewer',
  rows: goal.checks.map((text, i) => ({
    text,
    evidence: i === 1 ? { kind: 'alternative', reason: 'Observed manually' } : undefined,
  })),
}

test('Builder recording claims survive collection as untrusted hints', () => {
  const input = { path: file.name, caption: file.caption }
  for (const checks of [[], [1, 1], [65], [0], [1.5], ['1']])
    assert.equal(artifactInput.safeParse({ ...input, checks }).success, false)
  assert.deepEqual(artifactInput.parse({ ...input, checks: [1, 3] }).checks, [1, 3])
  const samples: (typeof file)[] = []
  collectSample(samples, file.job, file)
  assert.deepEqual(samples, [file])
  assert.match(sampleBrief({ artifacts: samples } as Step), /suggestedChecks.*1,3/)
  const proof = visualProof(goal)
  assert.equal(proof.phase, 'pending')
  const plan = clipPlan(proof, undefined, [], file, 'recording')!
  assert.deepEqual(plan.suggested, [0, 2])
  const opened = selectCoverage(plan, { phase: 'closed' }, { type: 'open' })
  assert.deepEqual(opened, { phase: 'choosing', selected: [] })
  assert.equal(selectCoverage(plan, opened, { type: 'confirm' }), opened)
})

test('only explicit selection fills gaps, preserves existing work and cannot double-confirm', () => {
  const plan = clipPlan(visualProof(goal, saved), saved, [], file, 'recording')!
  assert.deepEqual(plan.available, [0, 2])
  const empty = selectCoverage(plan, { phase: 'closed' }, { type: 'open' })
  assert.equal(selectCoverage(plan, empty, { type: 'toggle', index: 1 }), empty)
  const one = selectCoverage(plan, empty, { type: 'toggle', index: 0 })
  assert.deepEqual(selectCoverage(plan, one, { type: 'cancel' }), { phase: 'closed' })
  assert.deepEqual(selectCoverage(plan, one, { type: 'toggle', index: 0 }), empty)
  const both = selectCoverage(plan, one, { type: 'toggle', index: 2 })
  const result = selectCoverage(plan, both, { type: 'confirm' })
  assert.equal(result.phase, 'confirmed')
  assert.deepEqual(result.decision.rows[1], saved.rows[1])
  assert.equal(visualProof(goal, result.decision).phase, 'covered')
  assert.equal(selectCoverage(plan, result, { type: 'confirm' }), result)
  assert.equal(saved.rows[0].evidence, undefined)
})

test('foreign, conflicting, outdated or already decided coverage cannot be applied', () => {
  const proof = visualProof(goal, saved)
  for (const bad of [
    { ...file, created: 11 },
    { ...file, job: 'other' },
    { ...file, caption: 'other' },
    { ...file, id: crypto.randomUUID() },
  ])
    assert.equal(clipPlan(proof, saved, [], bad, 'recording'), undefined)
  assert.equal(clipPlan(proof, { ...saved, reviewer: 'other' }, [], file, 'recording'), undefined)
  assert.equal(
    clipPlan(proof, { ...saved, rows: saved.rows.slice().reverse() }, [], file, 'recording'),
    undefined,
  )
  assert.equal(
    clipPlan(proof, { kind: 'alternative', reason: 'draft' }, [], file, 'recording'),
    undefined,
  )
  assert.equal(clipPlan(proof, saved, [operator, operator], operator, 'operator'), undefined)
  assert.equal(clipPlan(proof, saved, [file], file, 'operator'), undefined)
  const op = clipPlan(proof, saved, [operator], operator, 'operator')!
  assert.deepEqual(op.suggested, [])
  assert.equal(op.evidence.kind, 'operator')
  const changed = { ...goal, checks: goal.checks.slice(0, 2) }
  assert.deepEqual(clipPlan(visualProof(changed), undefined, [], file, 'recording')?.suggested, [])
})
