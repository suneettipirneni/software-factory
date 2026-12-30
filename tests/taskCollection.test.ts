import assert from 'node:assert/strict'
import test from 'node:test'
import {
  handoffJobs,
  replacedTurns,
  needsTaskSave,
  patchTask,
  taskClock,
  tickTasks,
} from '../src/tasks/taskCollection.ts'
import type { Task } from '../src/tasks/types.ts'

function row(patch: Partial<Task> = {}): Task {
  return {
    id: 1,
    stage: 'Done',
    source: 'Local',
    title: 'Task',
    repo: 'project',
    branch: 'main',
    agent: 'Codex',
    seconds: 0,
    entries: [],
    ...patch,
  }
}

test('idle collections sleep until the earliest pending snooze, resume when active and stop on pause', () => {
  const paused = row({ stage: 'Building', paused: true })
  const archived = row()
  const queued = row({ stage: 'Queued' })
  const snapshot = row({ source: 'Transcript', stage: 'Building' })
  const idle = [paused, archived, queued, snapshot]
  assert.equal(taskClock(idle, 1).phase, 'idle')
  assert.equal(
    tickTasks(idle, (t) => t),
    idle,
  )
  const waiting = [
    ...idle,
    row({ stage: 'Review', snooze: 100 }),
    row({ stage: 'Review', snooze: 50 }),
  ]
  assert.deepEqual(taskClock(waiting, 1), { phase: 'sleeping', until: 50 })
  assert.deepEqual(taskClock(waiting, 50), { phase: 'sleeping', until: 100 })
  assert.equal(taskClock(waiting, 100).phase, 'idle')
  for (const active of [
    { ...paused, paused: false },
    { ...snapshot, following: true },
    row({ source: 'Codex', following: true, stage: 'Testing' }),
    row({ source: 'Demo', stage: 'Planning' }),
  ]) {
    assert.equal(taskClock([...waiting, active], 15).phase, 'ticking')
  }
})
test('clock ticks reuse unchanged rows, saving only simulation milestones', () => {
  const idle = row()
  const running = row({ id: 2, source: 'Demo', stage: 'Planning' })
  const before = [idle, running]
  const tick = tickTasks(before, (t) => (t === running ? { ...t, seconds: 1 } : t))
  assert.equal(tick[0], idle)
  assert.equal(tick[1].seconds, 1)
  assert.equal(running.seconds, 0)
  assert.equal(needsTaskSave(before, tick), false)
  assert.equal(needsTaskSave(tick, patchTask(tick, 2, { stage: 'Building' })), true)
  assert.equal(
    needsTaskSave(tick, patchTask(tick, 2, { entries: [{ kind: 'assistant', text: 'Started' }] })),
    true,
  )
})
test('stream deltas are replayable, but task edits, follow-up, review, completion and handoff filing persist', () => {
  const live = [row({ source: 'Codex', stage: 'Planning', following: true, job: 'job' })]
  const tick = patchTask(
    live,
    1,
    {
      seconds: 10,
      lastEvent: 150,
      stage: 'Building',
      entries: [{ kind: 'assistant', text: 'stream' }],
      plan: [],
    },
    'job',
  )
  assert.equal(needsTaskSave(live, tick), false)
  const edits: Partial<Task>[] = [
    { following: false },
    { job: 'new' },
    { decision: 'Approved' },
    { evidence: 'ok' },
    { acceptance: [] },
    { comments: [] },
    { handoffFiled: true },
    { requires: [2] },
    { snooze: 800 },
    { folder: 'next' },
    { pinned: true },
  ]
  for (const edit of edits)
    assert.ok(needsTaskSave(tick, patchTask(tick, 1, edit)), Object.keys(edit).join(','))
  const done = patchTask(
    tick,
    1,
    { following: false, stage: 'Review', outcome: 'completed' },
    'job',
  )
  assert.equal(patchTask(done, 1, { entries: [] }, 'job'), done)
  assert.equal(patchTask(tick, 1, { entries: [] }, 'stale'), tick)
  assert.equal(patchTask(done, 1, { stage: 'Review' }), done)
  assert.equal(patchTask(done, 99, { stage: 'Done' }), done)
  assert.ok(needsTaskSave([{ ...done[0], decision: 'Approved' }], done))
  assert.ok(needsTaskSave(done, patchTask(done, 1, { entries: [] })))
})
test('ignores imported rows, detects structural changes and reordering of saved rows', () => {
  const a = row(),
    b = row({ id: 2 }),
    imported = row({ id: 3, source: 'Transcript' })
  assert.equal(needsTaskSave([a, b], [imported, a, b]), false)
  assert.equal(needsTaskSave([a, imported, b], [a, b, imported]), false)
  assert.ok(needsTaskSave([a, b], [b, a]))
  assert.ok(needsTaskSave([a, b], [a]))
  assert.ok(needsTaskSave([a], [a, b]))
})
test('20,000 archived sessions and a streaming tail need one linear pass without walking archived fields', () => {
  const count = 20_000
  let visited = 0
  const archived = Array.from(
    { length: count },
    (_, id) =>
      new Proxy(row({ id }), {
        get(target, key, receiver) {
          visited++
          return Reflect.get(target, key, receiver)
        },
        ownKeys() {
          throw Error('Should not enumerate archived task fields')
        },
      }),
  )
  const before = [
    ...archived,
    row({ id: count, source: 'Codex', following: true, stage: 'Testing' }),
  ]
  const after = before.slice()
  after[count] = { ...before[count], seconds: 55, entries: [] }
  assert.equal(needsTaskSave(before, after), false)
  assert.ok(visited <= count * 2)
})

test('approval replaces the prior delivery in the review inbox, preserving the final Reviewer', () => {
  const previous = { id: 123, job: 'lead' }
  const final = { id: 124, job: 'review' }
  const records = handoffJobs([
    { id: 'paused', status: 'paused', proposal: { id: 'p' }, steps: [previous] },
    {
      id: 'declined',
      status: 'stopped',
      decisions: [{ action: 'rejected' }],
      steps: [{ id: 123, job: 'removed' }],
    },
    { id: 'complete', status: 'review', steps: [{ id: 123, job: 'tester' }, final] },
    { id: 'stalled', status: 'paused', steps: [{ id: 123, job: 'stalled-review' }] },
  ] as import('../shared/loops.ts').Goal[])
  assert.deepEqual(
    [...records],
    [
      ['lead', 'paused'],
      ['removed', 'declined'],
      ['tester', 'complete'],
    ],
  )
})

test('only superseded cancelled attempts with no operator work can leave the review inbox', () => {
  const step = {
    job: 'prior',
    id: 1,
    slot: 2,
    role: 'Tester',
    cycle: 1,
    outcome: 'stopped',
    cancellation: 'cancelled',
  }
  const next = { job: 'retry', id: 2, slot: 2, role: 'Tester', cycle: 1 }
  const task = row({
    source: 'Codex',
    id: 1,
    job: 'prior',
    goal: 'g',
    repo: 'shop',
    goalRole: 'Tester',
    goalCycle: 1,
    acceptance: [{ text: 'Check price', done: false }],
    outcome: 'stopped',
  })
  const goal = {
    repo: 'shop',
    id: 'g',
    checks: ['Check price'],
    steps: [step, next],
  } as import('../shared/loops.ts').Goal
  const eligible = replacedTurns([goal])
  assert.equal(eligible(task), true)
  for (const edit of [
    { repo: 'other' },
    { id: 2 },
    { goal: 'other' },
    { feedback: 'keep' },
    { comments: [{}] },
    { evidence: 'proof' },
    { snooze: 1 },
    { acceptance: [{ text: 'Check price', done: true }] },
    { acceptance: [{ text: 'New check', done: false }] },
    { acceptance: [] },
  ])
    assert.equal(eligible({ ...task, ...edit } as Task), false)
  assert.equal(replacedTurns([goal, goal])(task), false)
  for (const steps of [
    [step],
    [step, { ...next, cycle: 2 }],
    [step, { ...next, slot: 3 }],
    [{ ...step, cancellation: undefined }, next],
  ])
    assert.equal(replacedTurns([{ ...goal, steps } as typeof goal])(task), false)
})

test('terminal filing respects current review work, job identity and access without approving', () => {
  const active = row({
    stage: 'Building',
    source: 'Codex',
    job: 'a',
    access: 'read-only',
    following: true,
  })
  const patch: Partial<Task> = {
    stage: 'Review',
    outcome: 'completed',
    following: false,
    entries: [{ kind: 'assistant', text: 'Found it.' }],
  }
  const end = (t: Task) => patchTask([t], 1, patch, 'a', 'answered')[0]
  assert.equal(end(active).stage, 'Done')
  assert.equal(end(active).decision, undefined)
  assert.equal(patchTask([active], 1, patch, 'a')[0].stage, 'Review')
  for (const change of [
    { acceptance: [{ text: 'check it', done: false }] },
    { feedback: 'wait' },
    { report: 'scheduled' },
    { goal: 'goal' },
    { access: 'workspace-write' as const },
    { browser: 'app' },
    { plan: [{ step: 'verify', status: 'pending' }] },
  ])
    assert.equal(end({ ...active, ...change }).stage, 'Review')
  const newer = { ...active, job: 'b' }
  assert.equal(end(newer), newer)
  const reopened = { ...active, ...patch }
  assert.equal(end(reopened), reopened)
})
