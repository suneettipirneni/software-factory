import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matches } from '../src/tasks/filters.ts'
import type { Task } from '../src/tasks/types'

const session: Task = {
  id: 1,
  title: 'Repair discount',
  repo: 'local/ledger',
  branch: 'main',
  agent: 'Codex',
  stage: 'Review',
  source: 'Codex',
  seconds: 2,
  entries: [],
}

test('a reproduced regression remains searchable without marking the approved run failed', () => {
  const task: Task = {
    ...session,
    stage: 'Done',
    outcome: 'completed',
    decision: 'Approved',
    entries: [
      { kind: 'tool', text: 'node --test', toolState: 'output-error' },
      { kind: 'tool', text: 'node --test', toolState: 'output-available' },
    ],
  }
  assert.equal(matches(task, 'Approved'), true)
  assert.equal(matches(task, 'Failed'), false)
  assert.equal(matches(task, 'Failed commands'), true)
})
test('runner failure before the first tool is still a failed session', () => {
  const task: Task = { ...session, outcome: 'failed', entries: [] }
  assert.equal(matches(task, 'Failed'), true)
  assert.equal(matches(task, 'Failed commands'), false)
})

test('interrupted and recovered work can be found independently from failed attempts', () => {
  const run: Task = { ...session, job: 'a', outcome: 'interrupted', recoveredJob: 'a' }
  assert.equal(matches(run, 'Recovered'), true)
  assert.equal(matches(run, 'Interrupted'), true)
  assert.equal(matches(run, 'Failed'), false)
  assert.equal(matches({ ...run, job: 'b' }, 'Recovered'), false)
  assert.equal(matches({ ...run, outcome: 'completed' }, 'Interrupted'), false)
  assert.equal(matches(session, 'Recovered'), false)
})
