import assert from 'node:assert/strict'
import test from 'node:test'
import { issueSteps, readingNow, sessionSteps } from '../src/team/traceSteps.ts'
import type { Ticket, WorkUpdate } from '../shared/production/contracts.ts'
import type { Task } from '../src/tasks/types.ts'

test('read presence expires and only follows an active named reader', () => {
  const read = { at: 100, agent: 'Chen', outcome: 'reading', human: 1 }
  const state = { phase: 'building', channelActivity: { history: [read] } } as unknown as Ticket
  assert.equal(readingNow(state, 200)?.name, 'Chen')
  for (const now of [99, 90100]) assert.equal(readingNow(state, now), undefined)
  assert.equal(readingNow({ ...state, phase: 'failed' }, 200), undefined)
  for (const outcome of ['quiet', 'cancelled', 'failed', 'stale', 'reply', 'reaction']) {
    read.outcome = outcome
    assert.equal(readingNow(state, 200), undefined)
  }
})
test('room steps isolate attempts and people and ignore chat interleaving', () => {
  const rows = ['action', 'started', 'failed', 'action', 'reply', 'finding', 'passed'].map(
    (kind, i) => ({ kind, agent: i === 3 ? 'B' : 'A', stage: 'QA', text: String(i), at: i }),
  ) as WorkUpdate[]
  const result = issueSteps(rows)
  assert.deepEqual([...result.entries()].map(([r, s]) => [r.text, s.map((x) => x.label)]).sort(), [
    ['3', ['3']],
    ['5', ['2']],
    ['6', ['6']],
  ])
})
test('session trace exposes no args, output, prior turn or stale running state', () => {
  const task = {
    source: 'Codex',
    job: 'one',
    base: 1,
    following: true,
    entries: [
      { kind: 'diff' },
      { kind: 'tool', text: 'pnpm test private', detail: 'secret', toolState: 'input-available' },
    ],
  } as unknown as Task
  assert.deepEqual(sessionSteps(task), [{ label: 'Running tests', state: 'running' }])
  assert.equal(sessionSteps({ ...task, following: false })[0].state, 'action')
  assert.deepEqual(sessionSteps({ ...task, side: true }), [])
})
