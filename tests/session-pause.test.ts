import { reviewTransition } from '../server/codex/sessionReview.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { pauseReceipt, sessionPauses } from '../server/codex/sessionPause.ts'
import { pauseRequest, resumeRequest, startRequest, type PauseReason } from '../shared/contracts.ts'
import type { Request } from '../server/harness.ts'
import type { Admission } from '../server/db/admissions.ts'
import { admissionRow } from '../server/db/admissions.ts'

type Store = ReturnType<typeof openStore>
const repo = 'local/shop'
const admission: Admission = {
  prompt: 'Check refunds.',
  origin: { repo, reporter: 'Builder', source: 41 },
  session: { title: 'Refunds', profileId: 'build', profileRole: 'Builder' },
  effort: 'high',
  model: 'test-model',
  access: 'read-only',
}

// Exercise the same admission and journal transactions used on shutdown.
// The continuation boundary here is storage.start, without starting a worker.
function savePause(db: Store, reason: PauseReason, input = admission) {
  const id = randomUUID()
  const thread = randomUUID()
  db.start(id, input.access, input)
  const events = [
    { type: 'thread.started', thread_id: thread },
    { type: 'turn.started' },
    { type: 'turn.steered', text: "Don't run tests." },
  ].map((e, seq) => JSON.stringify({ ...e, seq }))
  for (const [seq, line] of events.entries()) db.append(id, seq, line, thread, 'running')
  const row = db.snapshot().tasks![0]
  const job = { thread, outcome: 'running', done: false, access: input.access, events }
  const pause = pauseReceipt(job, reason, input, row, 'original')
  assert.equal(pause.restricted, true)
  const terminal = JSON.stringify({
    type: 'error',
    message: 'Session paused.',
    pause,
    seq: events.length,
  })
  db.append(id, events.length, terminal, thread, 'paused')
  return { id, thread, row, job }
}

function control(db: Store, profile = 'original') {
  const requests: Request[] = []
  const pauses = sessionPauses(
    db,
    new Map(),
    () => profile,
    (request, id, input) => {
      requests.push(request)
      assert.equal(input.resumePaused, true)
      db.start(id, input.access, input)
    },
  )
  return { ...pauses, requests }
}

test('a shutdown pause survives SQLite reopen before task acknowledgment and resumes once in the original thread', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-session-pause-'))
  const file = join(root, 'store.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const before = openStore(root, file)
  const { id, thread } = savePause(before, 'shutdown')
  before.close()
  const after = openStore(root, file)
  t.after(() => after.close())
  after.recover()
  const sessions = control(after)
  assert.deepEqual(sessions.resumeAfterShutdown('local/other'), [])
  assert.deepEqual(control(after, 'changed').resumeAfterShutdown(repo), [])
  const [next] = sessions.resumeAfterShutdown(repo)
  assert.ok(next)
  assert.equal(after.find(id)?.owner?.supersededBy, next.id)
  assert.deepEqual(after.snapshot().tasks, [next.task])
  assert.equal(next.task.job, next.id)
  assert.equal(next.task.resumedFrom, id)
  assert.equal(next.task.following, true)
  assert.equal(next.task.base, next.task.entries.length)
  assert.deepEqual(
    next.task.entries.map((e) => e.kind),
    ['user', 'status'],
  )
  assert.equal(sessions.requests[0].thread, thread)
  assert.equal(sessions.requests[0].access, admission.access)
  assert.equal(sessions.requests[0].model, admission.model)
  assert.equal(sessions.requests[0].effort, admission.effort)
  assert.equal(sessions.requests[0].browser, undefined)
  assert.deepEqual(sessions.resumeAfterShutdown(repo), [])
  assert.deepEqual(sessions.resume(id, next.id, repo), next)
  assert.throws(() => sessions.resume(id, randomUUID(), repo), /already changed/)
  assert.equal(sessions.requests.length, 1)
})

test('manual pause, late manual hold, stop and interrupted launch never auto-resume', (t) => {
  for (const mode of ['manual', 'hold', 'stop', 'interrupted'] as const) {
    const db = openStore('.', ':memory:')
    t.after(() => db.close())
    const sessions = control(db)
    if (mode === 'interrupted') {
      db.start(randomUUID(), admission.access, admission)
      db.recover()
    } else {
      const { id } = savePause(db, mode === 'manual' ? 'manual' : 'shutdown')
      if (mode === 'hold') sessions.pause(id)
      if (mode === 'stop') db.stopPaused(id)
      assert.deepEqual(sessions.resumeAfterShutdown(repo), [])
      if (mode === 'stop')
        assert.throws(() => sessions.resume(id, randomUUID(), repo), /not paused/)
      else assert.equal(sessions.resume(id, randomUUID(), repo).task.id, 41)
    }
    assert.deepEqual(sessions.resumeAfterShutdown(repo), [])
  }
})

test('paused sessions reject revised thread permissions or resuming under a different project', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const { id, row } = savePause(db, 'manual')
  assert.equal(
    db.compareAndSave(
      { key: 'tasks', value: [{ ...row, access: 'workspace-write' }] },
      db.revision('tasks'),
    ).phase,
    'saved',
  )
  const sessions = control(db)
  assert.throws(() => sessions.resume(id, randomUUID(), repo), /original standalone/)
  assert.throws(() => sessions.resume(id, randomUUID(), 'local/another'), /not paused/)
  assert.equal(sessions.requests.length, 0)
  assert.equal(db.find(id)?.owner?.supersededBy, undefined)
})

test('no session pause without an accepted turn, no renderer-supplied permissions or internal flags', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const { id, row, job } = savePause(db, 'manual')
  assert.throws(
    () =>
      pauseReceipt(
        { ...job, events: job.events.slice(0, 1) },
        'manual',
        admission,
        row,
        'original',
      ),
    /start the turn/,
  )
  assert.throws(() =>
    pauseReceipt({ ...job, thread: undefined }, 'manual', admission, row, 'original'),
  )
  assert.throws(() => pauseReceipt({ ...job, done: true }, 'manual', admission, row, 'original'))
  assert.equal(pauseRequest.safeParse({ id, reason: 'shutdown' }).success, false)
  assert.equal(
    resumeRequest.safeParse({ id, requestId: randomUUID(), access: 'workspace-write' }).success,
    false,
  )
  assert.equal(startRequest.safeParse({ ...admission, resumePaused: true }).success, false)
  const dispatchId = randomUUID()
  const queued = { ...row, stage: 'Queued' as const, source: 'Local' as const, dispatchId }
  assert.equal(
    admissionRow({ ...admission, queueId: 41 }, [queued], randomUUID(), 1).dispatchId,
    dispatchId,
  )
})

test('pause terminates every live review phase and late results can never pass it', () => {
  for (const phase of ['building', 'reviewing', 'correcting'] as const) {
    const paused = reviewTransition(phase, 'pause')
    assert.equal(paused, 'paused')
    for (const action of ['pass', 'stop', 'review', 'revise', 'fail', 'pause'] as const)
      assert.equal(reviewTransition(paused, action), 'paused')
  }
})

test('a resumed admission never replaces another session waiting for acknowledgement', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const { id } = savePause(db, 'manual')
  const unrelated = randomUUID()
  db.start(unrelated, admission.access, {
    ...admission,
    origin: { ...admission.origin!, source: 56 },
  })
  const before = db.snapshot().tasks!.find((r) => r.job === unrelated)
  const next = control(db).resume(id, randomUUID(), repo)
  const tasks = db.snapshot().tasks!
  assert.equal(tasks.length, 2)
  assert.deepEqual(
    tasks.find((r) => r.job === unrelated),
    before,
  )
  assert.equal(db.sessionForJob(unrelated), undefined)
  assert.equal(tasks.find((r) => r.job === next.id)?.id, 41)
})

test('a removed engineer or changed profile cannot resume prior write permission', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const { id } = savePause(db, 'shutdown', {
    ...admission,
    access: 'workspace-write',
    session: { ...admission.session!, profileId: 'retired-engineer' },
  })
  const sessions = control(db)
  assert.deepEqual(sessions.resumeAfterShutdown(repo), [])
  assert.throws(() => sessions.resume(id, randomUUID(), repo), /permissions changed/)
  assert.equal(sessions.requests.length, 0)
})
