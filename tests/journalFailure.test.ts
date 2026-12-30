import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { supervisor } from '../server/codex/supervisor.ts'
import { openStore } from '../server/storage.ts'
import type { Job } from '../server/harness.ts'

// Fixture runners must never create profiles in the operator's Codex home.
const home = process.env.HOME
const temporary = mkdtempSync(join(tmpdir(), 'factory-journal-'))
test.before(() => {
  process.env.HOME = temporary
})
test.after(() => {
  if (home === undefined) delete process.env.HOME
  else process.env.HOME = home
  rmSync(temporary, { recursive: true, force: true })
})

const input = { prompt: 'Test', access: 'workspace-write', effort: 'low' } as const
const binary = resolve('tests/fixtures/codex')
async function terminal(job: Job) {
  while (!job.done) await once(job.updates, 'update')
  assert.equal(job.outcome, 'failed')
  const events = job.events.map((line) => JSON.parse(line))
  assert.deepEqual(
    events.map((e) => e.seq),
    events.map((_, i) => i),
  )
  assert.deepEqual(
    events.filter((e) => ['turn.completed', 'error'].includes(e.type)).map((e) => e.type),
    ['error'],
  )
  assert.match(events.at(-1).message, /storage failed/)
}

for (const type of ['thread.started', 'item.started', 'turn.completed']) {
  test(
    'journal rollback at ' + type + ' stops once and persists a sequenced failure',
    { timeout: 5000 },
    async (t) => {
      const db = openStore('.', ':memory:')
      const runner = supervisor('.', binary, {
        ...db,
        append(...args) {
          if (JSON.parse(args[2]).type === type) throw Error('SQLITE_FULL')
          db.append(...args)
        },
      })
      t.after(() => {
        runner.close()
        db.close()
      })
      const job = runner.start(input, 'one')
      await terminal(job)
      assert.equal(runner.activeCount(), 0)
      assert.equal(db.find(job.id)?.outcome, 'failed')
      assert.deepEqual(runner.start(input, job.id).events, job.events)
      assert.deepEqual(supervisor('.', binary, db).find(job.id)?.events, job.events)
    },
  )
}

test(
  'persistent storage failure remains replayable, blocks new work and repairs without launching twice',
  { timeout: 5000 },
  async (t) => {
    const db = openStore('.', ':memory:')
    let broken = true,
      starts = 0
    const runner = supervisor('.', binary, {
      ...db,
      start(...args) {
        starts++
        db.start(...args)
      },
      append(...args) {
        if (broken) throw Error('SQLITE_IOERR')
        db.append(...args)
      },
    })
    t.after(() => {
      runner.close()
      db.close()
    })
    const job = runner.start(input, 'one')
    await terminal(job)
    job.stop()
    assert.equal(runner.activeCount(), 0)
    assert.deepEqual(runner.start(input, 'one').events, job.events)
    assert.throws(() => runner.start(input, 'two'), /disk space/)
    assert.equal(starts, 1)
    broken = false
    const next = runner.start(input, 'two')
    assert.equal(starts, 2)
    assert.deepEqual(db.events('one'), job.events)
    assert.equal(db.find('one')?.outcome, 'failed')
    next.stop()
    assert.equal(next.outcome, 'stopped')
  },
)

test('synchronous launch failure plus journal outage is terminal and retryable without a child', async (t) => {
  const db = openStore('.', ':memory:')
  let broken = true
  const runner = supervisor('.', 'bad\0binary', {
    ...db,
    append(...args) {
      if (broken) throw Error('SQLITE_FULL')
      db.append(...args)
    },
  })
  t.after(() => {
    runner.close()
    db.close()
  })
  const job = runner.start(input, 'one')
  await terminal(job)
  broken = false
  assert.deepEqual(runner.start(input, 'one').events, job.events)
  assert.equal(db.find('one')?.outcome, 'failed')
})

test('orphan admission is not dispatched twice even after ambiguous commit', async (t) => {
  const db = openStore('.', ':memory:')
  const runner = supervisor('.', binary, {
    ...db,
    append(...args) {
      db.append(...args)
      throw Error('IO')
    },
  })
  t.after(() => {
    runner.close()
    db.close()
  })
  db.start('one', input.access)
  const job = runner.start(input, 'one')
  assert.equal(job.done, true)
  await terminal(job)
  assert.equal(db.events('one').length, 1)
  assert.equal(job.journal, 'failure-recorded')
})

test('a restart during an outage replays interruption instead of launching a replacement', async (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const runner = supervisor('.', binary, {
    ...db,
    append() {
      throw Error('SQLITE_FULL')
    },
  })
  const job = runner.start(input, 'one')
  job.stop()
  await terminal(job)
  runner.close()
  const restarted = supervisor('.', binary, db)
  const replay = restarted.start(input, 'one')
  assert.equal(replay.outcome, 'interrupted')
  assert.equal(JSON.parse(replay.events[0]).seq, 0)
  assert.match(replay.events[0], /restarted/)
  assert.equal(restarted.activeCount(), 0)
})

test('an exact committed stop is verified before replaying an ambiguous write', async (t) => {
  const db = openStore('.', ':memory:')
  const runner = supervisor('.', binary, {
    ...db,
    append(...args) {
      db.append(...args)
      throw Error('IO')
    },
  })
  t.after(() => {
    runner.close()
    db.close()
  })
  const job = runner.start(input, 'one')
  job.stop()
  assert.equal(job.outcome, 'stopped')
  assert.deepEqual(runner.find('one')?.events, job.events)
  assert.equal(job.events.length, 1)
})

test(
  'a committed event followed by a read outage cannot block later turns',
  { timeout: 5000 },
  async (t) => {
    const db = openStore('.', ':memory:')
    let offline = false
    const runner = supervisor('.', binary, {
      ...db,
      find(id) {
        if (offline) throw Error('read outage')
        return db.find(id)
      },
      append(...args) {
        if (offline) throw Error('offline')
        db.append(...args)
        if (args[0] === 'one' && args[1] === 0) {
          offline = true
          throw Error('lost acknowledgement')
        }
      },
    })
    t.after(() => {
      runner.close()
      db.close()
    })
    const job = runner.start(input, 'one')
    await terminal(job)
    offline = false
    const replay = runner.start(input, 'one')
    await terminal(replay)
    assert.equal(replay.events.length, 2)
    assert.deepEqual(db.events('one'), replay.events)
    runner.start(input, 'two').stop()
  },
)

const clear = { phase: 'clear', pending: 0 }
const pending = { phase: 'pending', pending: 1 }

test('operator retry repairs only retained failures and leaves an active reader untouched', (t) => {
  const db = openStore('.', ':memory:')
  const blocked = new Set(['one', 'two'])
  let writes = 0,
    starts = 0,
    checks = 0
  let valid = true
  const runner = supervisor(
    '.',
    binary,
    {
      ...db,
      start(...args) {
        starts++
        db.start(...args)
      },
      append(...args) {
        writes++
        if (blocked.has(args[0])) throw Error('SQLITE_FULL')
        db.append(...args)
      },
    },
    undefined,
    () => {
      checks++
      if (!valid) throw Error('Checkout changed')
    },
  )
  t.after(() => {
    runner.close()
    db.close()
  })
  const reader = { ...input, access: 'read-only' } as const
  const a = runner.start(reader, 'one')
  const b = runner.start(reader, 'two')
  const active = runner.start(reader, 'live')
  assert.deepEqual(runner.journalStatus(), clear)
  a.stop()
  b.stop()
  const before = { writes, checks }
  const two = { phase: 'pending', pending: 2 }
  assert.deepEqual(runner.journalStatus(), two)
  assert.deepEqual(runner.journalStatus(), two)
  assert.deepEqual({ writes, checks }, before)
  valid = false
  assert.throws(() => runner.retryJournal(), /Checkout changed/)
  assert.equal(writes, before.writes)
  valid = true
  assert.deepEqual(runner.retryJournal(), two)
  assert.equal(writes, before.writes + 2)
  blocked.delete('two')
  assert.deepEqual(runner.retryJournal(), pending)
  assert.equal(db.find('two')?.outcome, 'failed')
  assert.deepEqual(db.events('two'), b.events)
  assert.deepEqual(db.events('one'), [])
  blocked.clear()
  assert.deepEqual(runner.retryJournal(), clear)
  const repaired = writes
  assert.deepEqual(runner.retryJournal(), clear)
  assert.equal(writes, repaired)
  assert.equal(starts, 3)
  assert.equal(runner.activeCount(), 1)
  assert.equal(runner.find('live'), active)
  assert.equal(active.done, false)
  assert.equal(active.outcome, 'running')
  assert.deepEqual(active.events, [])
  assert.deepEqual(db.events('one'), a.events)
  active.stop()
  assert.equal(active.outcome, 'stopped')
  assert.deepEqual(runner.journalStatus(), clear)
})

test('closed runtimes cannot retry pending terminal writes even after disk recovery', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  let full = true,
    writes = 0
  const runner = supervisor('.', binary, {
    ...db,
    append(...args) {
      writes++
      if (full) throw Error('SQLITE_FULL')
      db.append(...args)
    },
  })
  const job = runner.start(input, 'one')
  runner.close()
  const before = writes
  assert.equal(job.journal, 'failure-pending')
  full = false
  assert.throws(() => runner.retryJournal(), /Workspace closed/)
  assert.equal(writes, before)
  assert.deepEqual(db.events(job.id), [])
  const restarted = supervisor('.', binary, db)
  assert.deepEqual(restarted.retryJournal(), clear)
  assert.equal(restarted.find(job.id)?.outcome, 'interrupted')
  assert.equal(restarted.activeCount(), 0)
  restarted.close()
})

test('ambiguous terminal commit is verified without replacing its stopped outcome', (t) => {
  const db = openStore('.', ':memory:')
  let offline = false
  const runner = supervisor('.', binary, {
    ...db,
    find(id) {
      if (offline) throw Error('read outage')
      return db.find(id)
    },
    append(...args) {
      if (offline) throw Error('offline')
      db.append(...args)
      offline = true
      throw Error('lost acknowledgement')
    },
  })
  t.after(() => {
    runner.close()
    db.close()
  })
  runner.start(input, 'one').stop()
  const committed = db.events('one')
  assert.equal(db.find('one')?.outcome, 'stopped')
  assert.deepEqual(runner.retryJournal(), pending)
  offline = false
  assert.deepEqual(runner.retryJournal(), clear)
  assert.equal(runner.find('one')?.outcome, 'stopped')
  assert.deepEqual(db.events('one'), committed)
  assert.equal(runner.activeCount(), 0)
})

test(
  'two consecutive lost acknowledgements reconcile the terminal slot exactly once',
  { timeout: 5000 },
  async (t) => {
    const db = openStore('.', ':memory:')
    let offline = false,
      starts = 0
    const runner = supervisor('.', binary, {
      ...db,
      start(...args) {
        starts++
        db.start(...args)
      },
      find(id) {
        if (offline) throw Error('read outage')
        return db.find(id)
      },
      append(...args) {
        if (offline) throw Error('offline')
        db.append(...args)
        offline = true
        throw Error('lost acknowledgement')
      },
    })
    t.after(() => {
      runner.close()
      db.close()
    })
    const job = runner.start(input, 'one')
    await terminal(job)
    assert.deepEqual(runner.journalStatus(), pending)
    assert.equal(db.find(job.id)?.outcome, 'running')
    offline = false
    assert.deepEqual(runner.retryJournal(), pending)
    const saved = db.events(job.id)
    assert.equal(saved.length, 2)
    assert.equal(db.find(job.id)?.outcome, 'failed')
    offline = false
    assert.deepEqual(runner.retryJournal(), clear)
    assert.deepEqual(db.events(job.id), saved)
    assert.deepEqual(runner.find(job.id)?.events, saved)
    assert.equal(starts, 1)
    assert.equal(runner.activeCount(), 0)
  },
)
