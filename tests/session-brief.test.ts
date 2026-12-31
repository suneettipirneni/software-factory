import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionBrief } from '../src/goals/sessionBrief.ts'
import type { Task } from '../src/tasks/types.ts'

const task: Task = {
  repo: 'web',
  id: 17,
  title: 'Fix checkout',
  branch: 'main',
  agent: 'Codex',
  seconds: 1,
  job: 'job',
  outcome: 'completed',
  stage: 'Done',
  source: 'Codex',
  access: 'workspace-write',
  instructions: 'Round once',
  entries: [
    { kind: 'user', text: 'Private playbook and references' },
    { kind: 'assistant', text: 'Already fixed' },
  ],
  acceptance: [{ text: 'Exact total', done: true, post: 'unrelated' }],
  decision: 'Approved',
  evidence: 'stale proof',
}

test('a session proposes only editable fields and plain checks', () => {
  const expected = {
    project: 'web',
    session: 17,
    job: 'job',
    seed: { title: 'Fix checkout', instructions: 'Round once', checks: ['Exact total'] },
  }
  assert.deepEqual(sessionBrief(task, 'web'), expected)
  assert.deepEqual(sessionBrief({ ...task, stage: 'Review' }, 'web'), expected)
  assert.equal(sessionBrief({ ...task, instructions: undefined }, 'web')?.seed.instructions, '')
})

test('foreign, in-flight and context-bound sessions cannot seed ordinary goals', () => {
  assert.equal(sessionBrief(task, 'other'), undefined)
  const invalid: Partial<Task>[] = [
    { job: undefined },
    { source: 'Demo' },
    { stage: 'Queued' },
    { following: true },
    { outcome: 'failed' },
    { goal: 'id' },
    { browser: 'grant' },
    { requires: [3] },
    { side: true },
    { acceptance: [{ text: 'one\ntwo', done: false }] },
    { instructions: 'a'.repeat(16001) },
  ]
  for (const fields of invalid) assert.equal(sessionBrief({ ...task, ...fields }, 'web'), undefined)
})
