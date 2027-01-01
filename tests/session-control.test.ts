import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  acceptsCommand,
  reconcileSessions,
  resumedTasks,
  sessionControl,
} from '../src/tasks/sessionControl.ts'
import { matches } from '../src/tasks/filters.ts'
import { outcome } from '../src/tasks/display.ts'
import { runPhase } from '../src/tasks/activity.ts'
import { taskClock } from '../src/tasks/taskCollection.ts'
import { phase } from '../src/team/feed.ts'
import type { Task } from '../src/tasks/types.ts'

const live: Task = {
  id: 42,
  title: 'Inspect',
  repo: 'local/example',
  branch: 'main',
  agent: 'Codex',
  source: 'Codex',
  stage: 'Building',
  seconds: 10,
  job: 'first',
  startedJob: 'first',
  following: true,
  outcome: 'running',
  entries: [{ kind: 'user', text: 'Check this' }],
}
const paused: Task = {
  ...live,
  outcome: 'paused',
  following: false,
  resumable: true,
  pauseReason: 'manual',
}
const admitted: Task = {
  ...live,
  job: 'second',
  startedJob: undefined,
  resumedFrom: live.job,
  entries: [...live.entries, { kind: 'status', text: 'Session resumed.' }],
  base: 2,
  stage: 'Planning',
}
const receipt = { id: admitted.job!, task: admitted }

test('the standalone pause command requires a started, interactive turn', () => {
  assert.equal(sessionControl(live), 'running')
  assert.equal(acceptsCommand(live, 'pause'), true)
  assert.equal(acceptsCommand(live, 'resume'), false)
  for (const patch of [
    { startedJob: 'older' },
    { goal: 'active' },
    { side: true },
    { dispatchId: 'queued' },
    { delegation: {} },
    { handoff: {} },
    { automation: {} },
    { investigation: {} },
  ]) {
    const other = { ...live, ...patch } as Task
    assert.equal(acceptsCommand(other, 'pause'), false)
    assert.equal(acceptsCommand(other, 'stop'), true)
  }
  for (const task of [
    { ...paused, stage: 'Done' },
    { ...paused, resumable: false },
    { ...paused, outcome: 'failed' },
  ] as Task[]) {
    assert.equal(sessionControl(task), 'unavailable')
  }
})
test('paused is neither live nor ready for review and can only resume or stop', () => {
  assert.equal(acceptsCommand(paused, 'pause'), false)
  assert.equal(acceptsCommand(paused, 'resume'), true)
  assert.equal(acceptsCommand(paused, 'stop'), true)
  assert.equal(phase(paused), 'Paused')
  assert.equal(outcome(paused), 'Paused')
  assert.equal(runPhase(paused), 'paused')
  assert.equal(matches(paused, 'Active'), false)
  assert.equal(matches(paused, 'Paused'), true)
  assert.equal(taskClock([paused], 0).phase, 'idle')
})
test('manual resume consumes one exact receipt and preserves concurrent edits', () => {
  const rows = [{ ...paused, pinned: true, title: 'Edited', browser: 'old' }]
  const next = resumedTasks(rows, paused, receipt)
  assert.equal(next.length, 1)
  assert.equal(next[0].job, admitted.job)
  assert.equal(next[0].title, 'Edited')
  assert.equal(next[0].pinned, true)
  assert.equal(next[0].browser, undefined)
  assert.equal(next[0].pauseReason, undefined)
  assert.equal(next[0].entries, admitted.entries)
  assert.equal(sessionControl(next[0]), 'stop-only')
  assert.equal(resumedTasks(next, paused, receipt), next)
  for (const patch of [
    { repo: 'other' },
    { id: 112 },
    { resumedFrom: 'stale' },
    { base: 0 },
    { job: 'older' },
  ])
    assert.equal(resumedTasks(rows, paused, { ...receipt, task: { ...admitted, ...patch } }), rows)
})
test('restore follows an exact shutdown admission even as the old journal drains, never manual or unrelated jobs', () => {
  for (const task of [live, { ...paused, pauseReason: 'shutdown' } as Task]) {
    const rows = [task]
    const next = reconcileSessions(rows, [admitted])
    assert.equal(next[0].job, admitted.job)
    assert.equal(reconcileSessions(next, [admitted]), next)
  }
  for (const task of [
    paused,
    { ...live, job: 'newer' },
    { ...paused, outcome: 'stopped' } as Task,
  ]) {
    const rows = [task]
    assert.equal(reconcileSessions(rows, [admitted]), rows)
  }
})

import { direction, sessionIntent, steeringTarget } from '../src/team/steering.ts'
import type { Ticket } from '../shared/production/contracts.ts'

test('scoped commands pause instead of cancelling, disallow implicit restarts and bind stale drafts', () => {
  const ticket = { id: 'a', phase: 'building', conversational: true, startRevision: 10 } as Ticket
  const hold: Ticket = { ...ticket, phase: 'paused' }
  for (const text of ['pause', 'Pause work.', 'Please pause this goal', 'Pause for now, please!']) {
    assert.equal(direction(text, ticket), 'pause')
    assert.equal(direction(text, hold), undefined)
    assert.equal(direction(text, { ...ticket, phase: 'decision' }), undefined)
  }
  for (const text of ['resume', 'Resume work.', 'please resume the session']) {
    assert.equal(direction(text, hold), 'resume')
    assert.equal(direction(text, ticket), undefined)
  }
  for (const text of ["Don't pause", 'Do not resume', 'Never cancel', 'Please don’t stop work']) {
    assert.equal(sessionIntent(text), 'negated')
    assert.equal(direction(text, ticket), undefined)
    assert.equal(direction(text, hold), undefined)
  }
  for (const text of [
    '> pause',
    'pause?',
    'pause and resume',
    'resume the recording',
    'How do I pause?',
  ]) {
    assert.equal(direction(text, ticket), undefined)
    assert.equal(direction(text, hold), undefined)
  }
  assert.equal(direction('stop', ticket), 'stop')
  assert.equal(direction('stop', hold), 'stop')
  assert.notEqual(steeringTarget(ticket), steeringTarget(hold))
})
