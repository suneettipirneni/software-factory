import test from 'node:test'
import assert from 'node:assert/strict'
import type { Goal, Step } from '../shared/loops.ts'
import { deliverySummary, handoffResult, stageResult } from '../src/goals/handoffResult.ts'

const lead: Step = {
  id: 1,
  job: 'lead',
  slot: 0,
  role: 'Lead',
  cycle: 1,
  started: 10,
  prompt: 'Inspect',
  outcome: 'completed',
  planning: 'ready',
  summary: 'Plan',
  commands: ['node --test'],
  failed: 1,
  verification: { state: 'failed', reason: 'Negative total' },
  files: [],
}
const builder: Step = {
  ...lead,
  job: 'build',
  id: 2,
  role: 'Builder',
  slot: 1,
  planning: undefined,
}
const tester: Step = { ...builder, role: 'Tester', slot: 2, job: 'test', id: 3 }
test('an admitted plan and a handed-off implementation retain their failed commands', () => {
  assert.equal(handoffResult(lead, builder)?.phase, 'planned')
  assert.equal(handoffResult(builder, tester)?.phase, 'handoff')
  assert.equal(builder.verification?.state, 'failed')
  assert.equal(handoffResult({ ...lead, planning: 'blocked' }, builder), undefined)
  assert.equal(handoffResult({ ...lead, outcome: 'stopped' }, builder), undefined)
  assert.equal(handoffResult(builder), undefined)
  assert.equal(handoffResult(builder, { ...tester, cycle: 2 }), undefined)
  assert.equal(
    handoffResult({ ...builder, gate: { state: 'invalid', reason: 'Regression' } }, tester),
    undefined,
  )
  assert.equal(handoffResult(tester, { ...tester, role: 'Reviewer', job: 'review' }), undefined)
})
test('a retry must replace an interrupted slot with a fresh job in that cycle', () => {
  const stopped = { ...tester, outcome: 'stopped' }
  const resumed = { ...tester, job: 'retry' }
  assert.equal(handoffResult(stopped, resumed)?.phase, 'retried')
  for (const next of [tester, { ...resumed, slot: 3 }, { ...resumed, cycle: 2 }, undefined])
    assert.equal(handoffResult(stopped, next), undefined)
  assert.equal(handoffResult({ ...stopped, blockerId: 'question' }, resumed), undefined)
})

test('the stage graph distinguishes evidence problems from a retried job and a successful TDD baseline', () => {
  assert.equal(stageResult(lead, builder).label, 'Plan ready')
  assert.equal(stageResult(builder, tester).label, 'Handed off')
  assert.equal(
    stageResult(
      { ...builder, gate: { state: 'met', command: 'node --test', test: 'floor' } },
      tester,
    ).phase,
    'baseline',
  )
  assert.equal(stageResult(tester).phase, 'revise')
  assert.equal(stageResult({ ...tester, outcome: undefined }).phase, 'pending')
  assert.equal(stageResult({ ...tester, outcome: 'stopped' }).phase, 'interrupted')
  assert.equal(
    stageResult({ ...tester, failed: 0, verification: { state: 'checked', reason: 'ok' } }).label,
    'Verified',
  )
  assert.equal(
    stageResult({ ...tester, outcome: 'stopped' }, { ...tester, job: 'fresh' }).phase,
    'retried',
  )
  assert.equal(
    stageResult({
      ...tester,
      role: 'Reviewer',
      failed: 0,
      verification: { state: 'checked', reason: 'ok' },
      criteria: [{ state: 'missing' }],
    }).phase,
    'revise',
  )
})
test('proof retries only supersede a matching slot when the next job exists', () => {
  const retry = {
    ...builder,
    proofRetry: 'retry' as const,
    verification: { state: 'missing' as const, reason: 'Open milestones' },
    failed: 0,
  }
  assert.equal(stageResult(retry).label, 'Needs revision')
  assert.equal(stageResult(retry, { ...builder, job: 'retry' }).label, 'Retried')
  assert.equal(stageResult(retry, { ...builder, job: 'retry', slot: 3 }).label, 'Needs revision')
  assert.equal(stageResult(retry, { ...builder, job: 'retry', cycle: 2 }).label, 'Needs revision')
})

test('an exhausted Tester hold summarizes the gap without leaking a shell command or inventing approval', () => {
  const note = 'Cycle limit reached. Tester 1 · /bin/zsh -lc private'
  const reviewer = {
    ...tester,
    role: 'Reviewer' as const,
    verification: { state: 'failed' as const, reason: note },
    summary: 'VERDICT: PASS',
    criteria: [{ state: 'pass' as const, evidence: 'checked' }],
  }
  const goal = { status: 'exhausted', cycle: 1, note, steps: [reviewer] } as Goal
  const progress = { checked: 2, testers: 3 }
  assert.match(
    deliverySummary(goal, progress),
    /reviewer accepted the result, but 1 independent check/,
  )
  assert.doesNotMatch(deliverySummary(goal, progress), /private/)
  assert.doesNotMatch(
    deliverySummary({ ...goal, steps: [{ ...reviewer, summary: 'VERDICT: REVISE' }] }, progress),
    /accepted/,
  )
  assert.equal(
    deliverySummary({ ...goal, note: 'Waiting for guidance' }, progress),
    'Waiting for guidance',
  )
})
