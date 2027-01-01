import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { launch, type Job } from '../server/harness.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import { createLoops } from '../server/codex/loop.ts'
import { openStore } from '../server/storage.ts'
const binary = resolve('tests/fixtures/codex')
const base = { access: 'read-only', effort: 'low' } as const
async function wait(job: Job) {
  while (!job.done) await once(job.updates, 'update')
  assert.equal(
    job.events.filter((line) => ['error', 'turn.completed'].includes(JSON.parse(line).type)).length,
    1,
  )
}
for (const [prompt, message] of [
  ['Broken frame', 'Invalid Codex event'],
  ['Exit early', 'disconnected'],
  ['Skip startup', 'timed out'],
  ['Hold this run', 'inactivity'],
  ['Oversized', 'message limit'],
]) {
  test('transport fault · ' + prompt, { timeout: 6000 }, async () => {
    const job = launch('.', { ...base, prompt }, binary, {
      limits: { startup: 1200, idle: 220, bytes: 3000 },
    })
    await wait(job)
    assert.equal(job.outcome, 'failed')
    assert.ok(job.events.at(-1)?.includes(message))
  })
}
test('storage failure fails closed and signals a single terminal outcome', async () => {
  const job = launch('.', { ...base, prompt: 'Test' }, binary, {
    record() {
      throw Error('Disk full')
    },
  })
  await wait(job)
  assert.equal(job.outcome, 'failed')
  assert.match(job.events[0], /storage failed/)
})
test('capacity, idempotent dispatch, writer exclusion, repeated stop and journal recovery', async () => {
  const db = openStore('.', ':memory:')
  const runner = supervisor('.', binary, db)
  const input = { ...base, prompt: 'Hold this run' }
  const key = randomUUID()
  const job = runner.start(input, key)
  assert.equal(runner.start(input, key), job)
  for (let i = 0; i < 3; i++) runner.start(input)
  assert.throws(() => runner.start(input), /busy/)
  assert.throws(() => runner.start({ ...input, access: 'workspace-write' }), /busy/)
  runner.close()
  job.stop()
  await wait(job)
  assert.equal(job.outcome, 'stopped')
  const replay = supervisor('.', binary, db).find(key)
  assert.deepEqual(replay?.events, job.events)
  db.close()
})
test(
  'backend improvement loop checkpoints, revises and reaches evidence-gated review',
  { timeout: 16000 },
  async () => {
    const db = openStore('.', ':memory:')
    const runner = supervisor('.', binary, db)
    const loops = createLoops(db, runner)
    const input = {
      title: 'Check',
      instructions: 'Verify',
      repo: 'test',
      budget: 2,
      checks: ['Pass'],
      write: false,
    }
    try {
      const [goal] = loops.handle({ action: 'start', input })
      for (let i = 0; i < 250 && goal.status === 'running'; i++) await delay(50)
      assert.equal(goal.status, 'review', goal.note)
      assert.deepEqual(
        goal.steps.map((s) => s.role),
        ['Lead', 'Builder', 'Tester', 'Reviewer', 'Builder', 'Tester', 'Reviewer'],
      )
      assert.match(goal.steps[4].prompt, /Missing a test/)
      assert.match(goal.steps[3].prompt, /Exit 0 · pnpm test\nPassed/)
      assert.equal(db.goals()[0].steps.length, 7)
      assert.ok(goal.steps.every((s) => db.find(s.job)?.access === 'read-only'))
    } finally {
      loops.close()
      runner.close()
      db.close()
    }
  },
)

test(
  'pause waits for the turn boundary, guidance reaches Builder, and the cycle limit stops revision',
  { timeout: 10000 },
  async () => {
    const db = openStore('.', ':memory:')
    const runner = supervisor('.', binary, db)
    const loops = createLoops(db, runner)
    const input = {
      title: 'Check',
      instructions: 'Verify',
      repo: 'test',
      budget: 1,
      checks: ['Pass'],
      write: true,
    }
    try {
      const [goal] = loops.handle({ action: 'start', input })
      loops.handle({ action: 'pause', id: goal.id })
      await wait(runner.find(goal.steps[0].job)!)
      assert.equal(goal.status, 'paused')
      assert.equal(goal.steps.length, 1)
      assert.equal(goal.next, 'Builder')
      loops.handle({ action: 'resume', id: goal.id, guidance: 'Check the offline case' })
      assert.match(goal.steps[1].prompt, /Operator guidance: Check the offline case/)
      for (let i = 0; i < 150 && String(goal.status) === 'running'; i++) await delay(40)
      assert.equal(goal.status, 'exhausted')
      assert.deepEqual(
        goal.steps.map((s) => db.find(s.job)?.access),
        ['read-only', 'workspace-write', 'read-only', 'read-only'],
      )
      assert.throws(
        () => loops.handle({ action: 'resume', id: goal.id, guidance: '' }),
        /no longer active/,
      )
    } finally {
      loops.close()
      runner.close()
      db.close()
    }
  },
)

test('an interrupted goal requires an explicit restart and a stopped goal stays stopped', async () => {
  const db = openStore('.', ':memory:')
  const runner = supervisor('.', binary, db)
  const loops = createLoops(db, runner)
  const input = {
    title: 'Check',
    instructions: 'Hold this run',
    repo: 'test',
    budget: 1,
    checks: ['Pass'],
    write: false,
  }
  const [goal] = loops.handle({ action: 'start', input })
  loops.close()
  runner.close()
  const next = supervisor('.', binary, db)
  const recovered = createLoops(db, next)
  try {
    const [blocked] = recovered.handle({ action: 'list' })
    assert.equal(blocked.status, 'blocked')
    assert.equal(blocked.steps.length, 1)
    recovered.handle({ action: 'resume', id: goal.id, guidance: 'Retry once' })
    assert.equal(blocked.steps.length, 2)
    recovered.handle({ action: 'stop', id: goal.id })
    assert.equal(next.find(blocked.steps[1].job)?.outcome, 'stopped')
    assert.equal(db.goals()[0].status, 'stopped')
  } finally {
    recovered.close()
    next.close()
    db.close()
  }
})

test(
  'steering belongs only to direct sessions and matching accepted inputs replay once',
  { timeout: 12000 },
  async () => {
    const db = openStore('.', ':memory:')
    const runner = supervisor('.', binary, db)
    const input = { ...base, prompt: 'Test live steer' }
    const limited = [
      undefined, // A delivery loop starts work internally, with no interactive admission.
      { ...input, side: true },
      { ...input, queueId: 122 },
      {
        ...input,
        session: { title: 'Routine', automation: { id: 'weekly', trigger: 'manual' as const } },
      },
      {
        ...input,
        session: {
          title: 'Reply',
          handoff: {
            discussion: 'dev',
            attempt: '1',
            from: 'Lead',
            channel: 'dev',
            topic: 'cart',
            turn: 1,
            limit: 2,
          },
        },
      },
    ]
    async function opened(job: Job) {
      while (!job.done && !job.events.some((line) => JSON.parse(line).type === 'turn.started'))
        await once(job.updates, 'update')
      assert.equal(job.done, false)
    }
    try {
      for (const admission of limited) {
        const controlled = runner.start(
          { ...input, side: admission && 'side' in admission && admission.side },
          randomUUID(),
          admission,
        )
        await opened(controlled)
        assert.equal(controlled.steer, undefined)
        controlled.stop()
      }
      const job = runner.start(input, randomUUID(), input)
      await opened(job)
      assert.ok(job.steer)
      const key = randomUUID()
      await Promise.all([job.steer(key, 'Compare results'), job.steer(key, 'Compare results')])
      await job.steer(randomUUID(), 'Complete now')
      await wait(job)
      const replay = runner.find(job.id)!
      assert.equal(replay.outcome, 'completed')
      assert.equal(replay.steer, undefined)
      const corrections = replay.events
        .map((line) => JSON.parse(line))
        .filter((e) => e.type === 'turn.steered')
      assert.deepEqual(
        corrections.map((e) => e.text),
        ['Compare results', 'Complete now'],
      )
    } finally {
      runner.close()
      db.close()
    }
  },
)

test('an ephemeral Team conversation can precede a writer without admitting another session or thread', async (t) => {
  const db = openStore('.', ':memory:')
  const runner = supervisor('.', binary, db)
  t.after(() => {
    runner.close()
    db.close()
  })
  const input = {
    ...base,
    prompt: 'Hold this run',
    origin: { source: 148, repo: 'local/project', reporter: 'Builder' },
  }
  const session = {
    title: 'Question',
    handoff: {
      discussion: 'topic',
      attempt: 'one',
      from: 'You',
      channel: 'engineering',
      topic: 'Question',
      turn: 1,
      limit: 1,
    },
  }
  const question = runner.start(input, randomUUID(), { ...input, session })
  const writer = runner.start({ ...base, prompt: 'Hold this run', access: 'workspace-write' })
  const next = { ...input, origin: { ...input.origin, source: 149 } }
  const another = { ...session, handoff: { ...session.handoff, discussion: 'other' } }
  assert.throws(() => runner.start(next, randomUUID(), { ...next, session }), /busy/)
  assert.throws(
    () => runner.start({ ...next, thread: 'old' }, randomUUID(), { ...next, session: another }),
    /busy/,
  )
  assert.throws(
    () => runner.start(next, randomUUID(), { ...next, session: another, queueId: 1 }),
    /busy/,
  )
  assert.throws(
    () => runner.start(next, randomUUID(), { ...next, session: another, id: randomUUID() }),
    /busy/,
  )
  assert.throws(() => runner.start({ ...next, access: 'workspace-write' }), /busy/)
  const peer = runner.start(next, randomUUID(), { ...next, session: another })
  assert.equal(runner.activeCount(), 3)
  question.stop()
  await wait(question)
  assert.equal(writer.done, false)
  assert.equal(peer.done, false)
  assert.equal(db.find(peer.id)?.access, 'read-only')
  assert.equal(db.find(writer.id)?.access, 'workspace-write')
})
