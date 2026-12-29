import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/storage.ts'
import { intervals } from '../shared/schedule.ts'
import { relatedSessions } from '../src/workspace/resourceTools.ts'
import type { RecordItem } from '../shared/contracts.ts'
import type { Task } from '../src/tasks/types.ts'
import { applyDeliveries, occurrence } from '../shared/schedule.ts'
import { importScheduled } from '../src/tasks/scheduled.ts'
import { runState, scheduleAction, changeOccurrence } from '../src/workspace/runHistory.ts'
import { sessionCode } from '../shared/sessionCode.ts'
import { admissionRow } from '../server/db/admissions.ts'
import { schedulePageSize, task as taskSchema } from '../shared/contracts.ts'

const job: RecordItem = {
  kind: 'Automations',
  name: 'Preflight',
  id: 'release',
  body: 'check',
  repo: 'local/site',
  cadence: 'Hourly',
  next: 1000,
  enabled: true,
}
const book: RecordItem = {
  id: 'check',
  kind: 'Playbooks',
  name: 'Test',
  body: 'Test the interface',
}
const now = 1000 + 2 * intervals.Hourly + 70

test('automation history survives renaming and never claims another run by its title', () => {
  const task: Task = {
    id: -1,
    title: 'Preflight',
    repo: 'local/site',
    source: 'Local',
    stage: 'Queued',
    entries: [],
    agent: 'Codex',
    seconds: 0,
    branch: 'main',
    playbook: 'check',
    automation: { id: 'release', trigger: 'manual' },
  }
  const rows = [
    task,
    { ...task, id: -2, automation: undefined },
    { ...task, id: -3, repo: 'other' },
  ]
  assert.deepEqual(relatedSessions({ ...job, name: 'Renamed', body: 'new-playbook' }, rows), [task])
  assert.deepEqual(relatedSessions({ ...job, id: 'other' }, rows), [])
})

test('a delayed schedule records its exact occurrence, skipped intervals and a stable launch id', () => {
  const db = openStore('.', ':memory:')
  try {
    db.save({ key: 'library', value: [book, job] })
    db.tick(now)
    const [row] = db.tickets()
    assert.deepEqual(row.automation, {
      id: 'release',
      trigger: 'schedule',
      due: 1000,
      queuedAt: now,
      skipped: 2,
      cadence: 'Hourly',
    })
    assert.match(row.dispatchId!, /^[a-f0-9-]{36}$/)
    db.tick(now)
    assert.deepEqual(db.tickets(0), [row])
    assert.deepEqual(db.tickets(1), [])
    db.tick(1000 + 3 * intervals.Hourly)
    const [later] = db.tickets(1)
    assert.equal(later.id, -2)
    assert.notEqual(later.dispatchId, row.dispatchId)
  } finally {
    db.close()
  }
})

const receipt = {
  id: -1,
  title: job.name,
  profile: 'Builder',
  prompt: book.body,
  playbook: book.id,
  repo: job.repo!,
  createdAt: now,
  automation: occurrence(job, now),
  dispatchId: crypto.randomUUID(),
}

test('a ticket advances only its own clock even after missed polls and stale responses', () => {
  const rows = [job, { ...job, id: 'same-name' }]
  const advanced = applyDeliveries(rows, [receipt])
  assert.equal(advanced[0].next, 1000 + 3 * intervals.Hourly)
  assert.equal(advanced[1], rows[1])
  assert.equal(applyDeliveries(advanced, [receipt]), advanced)
  for (const other of [{ repo: 'other' }, { playbook: 'other' }, { automation: undefined }]) {
    assert.equal(applyDeliveries(rows, [{ ...receipt, ...other }]), rows)
  }
  const paused = [{ ...job, enabled: false }]
  assert.equal(applyDeliveries(paused, [receipt]), paused)
  const later = 1000 + 3 * intervals.Hourly
  assert.equal(
    applyDeliveries(rows, [
      receipt,
      { ...receipt, automation: occurrence({ ...job, next: later }, later) },
    ])[0].next,
    later + intervals.Hourly,
  )
})

test('skip and restore preserve the same queued ticket and never revive a running session', () => {
  const rows = importScheduled([], [receipt, receipt])
  assert.equal(rows.length, 1)
  const queued = rows[0]
  assert.equal(sessionCode(queued.id), 'SF-S1')
  assert.equal(sessionCode(1), 'SF-1')
  const skipped = changeOccurrence(rows, queued, 'skip')
  assert.equal(runState(skipped[0]).label, 'Skipped')
  assert.equal(scheduleAction(skipped[0]), 'restore')
  assert.equal(importScheduled(skipped, [receipt]), skipped)
  assert.equal(changeOccurrence(skipped, queued, 'skip'), skipped)
  const restored = changeOccurrence(skipped, skipped[0], 'restore')
  assert.equal(restored[0].dispatchId, receipt.dispatchId)
  const launched = admissionRow(
    {
      origin: { repo: queued.repo, source: queued.id, reporter: 'Builder' },
      queueId: queued.id,
      prompt: book.body,
      access: 'read-only',
      effort: 'medium',
    },
    [taskSchema.parse(restored[0])],
    receipt.dispatchId,
    now + 500,
  )
  assert.deepEqual(launched.automation, receipt.automation)
  const running: Task = {
    ...queued,
    stage: 'Planning',
    outcome: 'running',
    source: 'Codex',
    job: receipt.dispatchId,
  }
  assert.equal(scheduleAction(running), undefined)
  assert.equal(runState(running).phase, 'Running')
  const failed: Task = { ...running, stage: 'Done', outcome: 'failed' }
  assert.equal(runState(failed).phase, 'Attention')
})

test('cursor pages drain in order and limit the number of prompts read at once', () => {
  const db = openStore('.', ':memory:')
  try {
    const schedules = Array.from({ length: schedulePageSize + 1 }, (_, i) => ({
      ...job,
      id: 'clock-' + i,
    }))
    db.save({ key: 'library', value: [book, ...schedules] })
    db.tick(now)
    const rows = db.tickets(0)
    assert.equal(rows.length, schedulePageSize)
    const rest = db.tickets(-rows.at(-1)!.id)
    assert.equal(rest.length, 1)
    assert.equal(rest[0].id, -schedulePageSize - 1)
    assert.deepEqual(db.tickets(-rest[0].id), [])
  } finally {
    db.close()
  }
})
