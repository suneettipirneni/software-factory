import assert from 'node:assert/strict'
import test from 'node:test'
import type { Task } from '../src/tasks/types.ts'
import type { Step } from '../shared/loops.ts'
import { handoffSource, stepEvidence } from '../src/team/handoffView.ts'

const source = {
  discussion: 'discussion',
  attempt: 'first',
  from: 'You',
  turn: 1,
  limit: 2,
  channel: 'team',
  topic: 'Check release',
}
const previous = {
  id: 1,
  repo: 'project',
  job: 'first',
  source: 'Codex',
  profile: 'Tester',
  handoff: source,
  outcome: 'completed',
  access: 'read-only',
} as Task
const current = {
  ...previous,
  id: 2,
  job: 'second',
  profile: 'Reviewer',
  handoff: { ...source, from: 'Tester', previous: 1, attempt: 'second', turn: 2 },
}
test('navigation follows distinct attempts for successive speakers, withdraws on ambiguity, and recovers', () => {
  assert.equal(handoffSource(previous, undefined, []).phase, 'initial')
  const project = (rows: Task[]) => handoffSource(current, undefined, rows)
  assert.equal(project([]).phase, 'unavailable')
  assert.deepEqual(project([previous]), { phase: 'linked', id: 1 })
  assert.equal(project([previous, previous]).phase, 'unavailable')
  for (const patch of [
    { side: true },
    { repo: 'wrong' },
    { goal: 'other' },
    { profile: 'other' },
    { outcome: 'failed' as const },
    { following: true },
    { access: 'workspace-write' as const },
  ])
    assert.equal(project([{ ...previous, ...patch }]).phase, 'unavailable')
  for (const patch of [
    { attempt: 'second' },
    { channel: 'wrong' },
    { discussion: 'wrong' },
    { turn: 2 },
    { limit: 3 },
    { topic: 'other' },
  ])
    assert.equal(project([{ ...previous, handoff: { ...source, ...patch } }]).phase, 'unavailable')
  assert.equal(
    handoffSource({ ...current, goal: 'missing' }, undefined, [previous]).phase,
    'unavailable',
  )
  assert.equal(project([previous]).phase, 'linked')
})
test('evidence describes counts only and does not infer passing checks from empty results', () => {
  assert.equal(stepEvidence({ commands: [], files: [], failed: 0 } as unknown as Step), '')
  assert.equal(
    stepEvidence({
      commands: ['private'],
      files: ['sensitive'],
      failed: 1,
      criteria: [{ state: 'pass', evidence: 'internal' }, { state: 'missing' }],
    } as Step),
    '1 command · 1 failed · 1 file · 1/2 criteria met',
  )
})
test('Builder handoffs show milestone progress without repeating intermediate red tests', () => {
  const step = {
    role: 'Builder',
    commands: ['run tests', 'run again'],
    failed: 1,
    files: ['private'],
    milestones: [
      { step: 'reproduce', status: 'completed' },
      { step: 'verify', status: 'inProgress' },
    ],
  } as Step
  assert.equal(stepEvidence(step), '1/2 milestones · 1 file')
  assert.equal(stepEvidence({ ...step, milestones: [] }), '2 commands · 1 failed · 1 file')
})
