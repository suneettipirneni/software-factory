import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createLoops } from '../server/codex/loop.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import { openStore } from '../server/storage.ts'
import type { Job, Request } from '../server/harness.ts'
import type { Goal } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

const pipeline = freezeTeam(standard, [])
pipeline.steps.shift()
const start = {
  action: 'start',
  input: {
    title: 'Repair',
    instructions: 'Check the boundary',
    repo: 'local',
    checks: ['Verify'],
    budget: 1,
    write: true,
    pipeline,
  },
}

// A real second SQLite connection denies writes, without touching the journal
// schema. This suite launches no CLI.
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-goal-storage-'))
  const file = join(dir, 'fixture.sqlite')
  const db = openStore('.', file)
  const readonly = new DatabaseSync(file, { readOnly: true })
  const journal = supervisor('.', 'unused', db)
  const calls: Job[] = []
  const fault = {
    admission: 'normal',
    writes: false,
    catalog: false,
    lookup: false,
    missing: false,
    terminal: false,
  }
  let denied = 0
  function finish(job: Job, outcome = 'completed') {
    job.outcome = outcome
    job.done = true
    const message = JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'Done' },
    })
    const terminal = JSON.stringify({ type: outcome === 'completed' ? 'turn.completed' : 'error' })
    db.append(job.id, 0, message, undefined, 'running')
    if (!fault.terminal) db.append(job.id, 1, terminal, undefined, outcome)
    job.events.push(message, terminal)
    job.updates.emit('update')
  }
  const store = {
    find: db.find,
    goals() {
      if (fault.catalog) throw Error('unavailable')
      return db.goals()
    },
    saveGoal(g: Goal) {
      if (fault.writes) {
        try {
          readonly
            .prepare('INSERT OR REPLACE INTO goals(id,body) VALUES (?,?)')
            .run(g.id, JSON.stringify(g))
        } catch (e) {
          if ((e as { errcode: number }).errcode === 8) denied++
          throw e
        }
      }
      db.saveGoal(g)
    },
  }
  const runner = {
    find(id?: string) {
      if (fault.lookup) throw Error('job read unavailable')
      if (fault.missing) return
      return journal.find(id)
    },
    start(req: Request, id?: string) {
      assert.ok(id)
      if (fault.admission === 'rejected') throw Error('Busy')
      db.start(id, req.access)
      if (fault.admission === 'uncertain') throw Error('Admission interrupted')
      const job: Job = {
        id,
        access: req.access,
        events: [],
        updates: new EventEmitter(),
        done: false,
        outcome: 'running',
        stop() {
          finish(job, 'stopped')
        },
      }
      calls.push(job)
      return job
    },
  }
  let loop = createLoops(store, runner)
  t.after(() => {
    loop.close()
    journal.close()
    readonly.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    db,
    calls,
    fault,
    denied: () => denied,
    finish,
    handle: (body: unknown) => loop.handle(body),
    shutdown: () => loop.pauseForShutdown(),
    restore: (project = 'local') => loop.resumeAfterShutdown(project),
    restart() {
      loop.close()
      loop = createLoops(store, runner)
    },
  }
}

test('SQLite read-only admission, guidance and resume never publish an unsaved input', async (t) => {
  const w = setup(t)
  w.fault.writes = true
  assert.throws(() => w.handle(start), /Cannot save/)
  assert.deepEqual(w.handle({ action: 'list' }), [])
  w.fault.writes = false
  const [goal] = w.handle(start)
  const id = goal.id
  w.fault.writes = true
  assert.throws(
    () => w.handle({ action: 'guide', id, job: w.calls[0].id, guidance: 'discard' }),
    /Cannot save/,
  )
  assert.throws(() => w.handle({ action: 'pause', id }), /Checkpoint failed/)
  assert.equal(goal.status, 'blocked')
  w.fault.writes = false
  w.finish(w.calls[0])
  await tick()
  assert.equal(w.calls.length, 1)
  assert.equal(goal.slot, 1)
  w.fault.writes = true
  const resume = { action: 'resume', id, guidance: 'try once' }
  assert.throws(() => w.handle(resume), /Checkpoint failed/)
  assert.deepEqual(goal.feedback, [])
  assert.deepEqual(w.db.goals()[0].feedback, [])
  assert.equal(w.calls.length, 1)
  assert.equal(w.denied(), 4)
  w.fault.writes = false
  w.handle(resume)
  assert.deepEqual(goal.feedback, ['try once'])
  assert.equal(w.calls.length, 2)
  assert.equal(goal.steps[1].role, 'Tester')
})

test('SQLite failure on stop cancels immediately, rejects resume and permits saving only the stop', async (t) => {
  const w = setup(t)
  const [g] = w.handle(start)
  w.fault.writes = true
  w.fault.lookup = true
  const stop = { action: 'stop', id: g.id }
  assert.throws(() => w.handle(stop), /Stopped locally/)
  assert.equal(w.calls[0].outcome, 'stopped')
  assert.equal(w.denied(), 2)
  assert.equal(g.status, 'stopped')
  assert.throws(() => w.handle({ action: 'resume', id: g.id, guidance: '' }), /no longer active/)
  await tick()
  assert.equal(w.calls.length, 1)
  assert.equal(w.db.goals()[0].status, 'running')
  w.fault.writes = false
  w.handle(stop)
  assert.equal(w.db.goals()[0].status, 'stopped')
  assert.equal(w.db.goals()[0].steps[0].outcome, 'stopped')
  w.restart()
  assert.equal(w.handle({ action: 'list' })[0].status, 'stopped')
})

test('simultaneous journal and checkpoint failures never discard an uncertain Builder reservation', async (t) => {
  const w = setup(t)
  const [g] = w.handle(start)
  const resume = { action: 'resume', id: g.id, guidance: '' }
  w.fault.terminal = w.fault.writes = true
  w.finish(w.calls[0], 'failed')
  assert.equal(w.denied(), 1)
  assert.equal(w.db.find(w.calls[0].id)?.outcome, 'running')
  w.fault.writes = false
  w.fault.missing = true
  w.handle(resume)
  assert.match(g.note, /uncertain/)
  assert.equal(g.steps[0].job, w.calls[0].id)
  await tick()
  assert.equal(w.calls.length, 1)
  w.fault.missing = false
  w.db.recover()
  w.handle(resume)
  assert.equal(g.steps[0].outcome, 'interrupted')
  assert.match(g.note, /Inspect the working tree/)
  assert.equal(w.calls.length, 1)
  w.handle(resume)
  assert.equal(w.calls.length, 2)
  assert.equal(g.steps[1].role, 'Builder')
})

test('recovery fails closed across unreadable catalog, unavailable journal and read-only checkpoint', async (t) => {
  const w = setup(t)
  const [goal] = w.handle(start)
  w.fault.writes = true
  w.finish(w.calls[0])
  w.fault.catalog = true
  w.restart()
  assert.throws(() => w.handle(start), /storage unavailable/)
  assert.throws(() => w.handle({ action: 'list' }), /storage unavailable/)
  w.fault.catalog = false
  w.fault.lookup = true
  const [g] = w.handle({ action: 'list' })
  assert.equal(g.status, 'blocked')
  assert.match(g.note, /journal/)
  const resume = { action: 'resume', id: goal.id, guidance: '' }
  w.handle(resume)
  w.fault.lookup = false
  w.handle(resume)
  await tick()
  assert.equal(w.denied(), 2)
  assert.equal(w.calls.length, 1)
  assert.equal(g.steps[0].outcome, undefined)
  w.fault.writes = false
  w.handle(resume)
  assert.equal(g.steps[0].outcome, 'completed')
  assert.equal(g.steps[1].role, 'Tester')
  assert.equal(w.calls.length, 2)
})

test('a pending terminal error can only recover after the supervisor records the failure', async (t) => {
  const w = setup(t)
  const [g] = w.handle(start)
  const resume = { action: 'resume', id: g.id, guidance: '' }
  w.fault.terminal = true
  w.calls[0].journal = 'failure-pending'
  w.finish(w.calls[0], 'failed')
  assert.match(g.note, /journal write pending/)
  assert.equal(g.steps[0].outcome, undefined)
  w.handle(resume)
  await tick()
  assert.equal(w.calls.length, 1)
  assert.equal(w.db.find(w.calls[0].id)?.outcome, 'failed')
  assert.equal(g.steps[0].outcome, 'failed')
  assert.match(g.note, /Inspect the working tree/)
  assert.equal(g.status, 'blocked')
})

test('a verified ambiguous commit uses the SQLite outcome, never the synthetic live failure', async (t) => {
  const w = setup(t)
  const [g] = w.handle(start)
  const job = w.calls[0]
  const resume = { action: 'resume', id: g.id, guidance: '' }
  w.db.append(
    job.id,
    0,
    JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'Durable result' },
    }),
    undefined,
    'running',
  )
  w.db.append(job.id, 1, JSON.stringify({ type: 'turn.completed' }), undefined, 'completed')
  Object.assign(job, {
    journal: 'commit-verified',
    done: true,
    outcome: 'failed',
    events: [JSON.stringify({ type: 'error', message: 'storage failure' })],
  })
  job.updates.emit('update')
  job.updates.emit('update')
  await tick()
  assert.equal(g.status, 'blocked')
  assert.equal(w.calls.length, 1)
  assert.equal(g.steps[0].outcome, undefined)
  w.handle(resume)
  assert.equal(g.steps[0].summary, 'Durable result')
  assert.equal(g.steps[0].outcome, 'completed')
  assert.equal(g.steps[1].role, 'Tester')
  assert.equal(w.calls.length, 2)
})

test('rejected dispatches drop unused reservations but uncertain admissions are inspected before retry', (t) => {
  const w = setup(t)
  w.fault.admission = 'rejected'
  const [g] = w.handle(start)
  assert.equal(g.status, 'blocked')
  assert.equal(g.steps.length, 0)
  const resume = { action: 'resume', id: g.id, guidance: '' }
  w.fault.admission = 'uncertain'
  w.handle(resume)
  assert.equal(g.steps.length, 1)
  assert.equal(g.status, 'blocked')
  assert.equal(w.db.find(g.steps[0].job)?.outcome, 'running')
  w.fault.admission = 'normal'
  w.handle(resume)
  assert.equal(g.steps[0].outcome, 'failed')
  assert.equal(w.calls.length, 0)
  w.handle(resume)
  assert.equal(w.calls.length, 1)
  assert.notEqual(w.calls[0].id, g.steps[0].job)
})

test('a cancelled turn recovers the exact reservation after a failed terminal checkpoint', (t) => {
  const w = setup(t)
  const [g] = w.handle(start)
  const job = w.calls[0]
  job.stop = () => {
    w.fault.writes = true
    w.finish(job)
  }
  assert.throws(
    () => w.handle({ action: 'cancel-turn', id: g.id, job: job.id }),
    /Checkpoint failed/,
  )
  assert.equal(w.db.goals()[0].steps[0].cancellation, 'requested')
  w.fault.writes = false
  w.restart()
  const [restored] = w.handle({ action: 'list' })
  assert.equal(restored.status, 'blocked')
  assert.equal(restored.steps[0].cancellation, 'cancelled')
  assert.equal(restored.steps[0].outcome, 'stopped')
  assert.equal(w.calls.length, 1)
  w.handle({ action: 'resume', id: g.id, job: job.id, guidance: '' })
  assert.equal(w.calls[1].access, 'workspace-write')
  assert.equal(restored.steps[1].role, 'Builder')
})

test('cancel interrupts a running worker even when SQLite refuses both checkpoints', (t) => {
  const w = setup(t)
  const [g] = w.handle(start)
  w.fault.writes = true
  const job = w.calls[0]
  assert.throws(
    () => w.handle({ action: 'cancel-turn', id: g.id, job: job.id }),
    /Checkpoint failed/,
  )
  assert.equal(job.outcome, 'stopped')
  assert.equal(w.denied(), 2)
  w.fault.writes = false
  const resume = { action: 'resume', id: g.id, job: job.id, guidance: '' }
  w.handle(resume)
  assert.equal(w.calls.length, 1)
  assert.equal(g.steps[0].cancellation, 'cancelled')
  w.handle(resume)
  assert.equal(w.calls.length, 2)
})

test('Desktop restart only resumes the matching automatically paused slot once', (t) => {
  const w = setup(t)
  const [goal] = w.handle(start)
  w.shutdown()
  assert.equal(w.db.goals()[0].status, 'paused')
  assert.equal(w.calls[0].outcome, 'stopped')
  w.restart()
  w.restore('other')
  assert.equal(w.calls.length, 1)
  w.restore()
  w.restore()
  assert.equal(w.calls.length, 2)
  assert.equal(w.db.goals()[0].id, goal.id)
  assert.equal(w.db.goals()[0].shutdownPause, undefined)
  w.handle({ action: 'pause', id: goal.id })
  w.finish(w.calls[1])
  w.shutdown()
  w.restart()
  w.restore()
  assert.equal(w.calls.length, 2)
})
