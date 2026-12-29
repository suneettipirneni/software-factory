import { sessionCode } from '../shared/sessionCode.ts'
import { buildFeed } from '../src/team/feed.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once, EventEmitter } from 'node:events'
import { setImmediate as nextTick } from 'node:timers/promises'
import { createLoops } from '../server/codex/loop.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import { openStore } from '../server/storage.ts'
import type { Goal, GoalInput } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

function input(): GoalInput {
  const pipeline = freezeTeam(standard, [])
  const [, builder, tester, reviewer] = pipeline.steps
  pipeline.steps = [
    builder,
    { ...tester, name: 'Unit', brief: 'Run the unit suite.', model: 'unit-model', effort: 'low' },
    {
      ...tester,
      name: 'Integration',
      brief: 'Run the integration suite.',
      model: 'integration-model',
      effort: 'high',
    },
    reviewer,
  ]
  return {
    pipeline,
    title: 'Ship',
    checks: ['Verify'],
    write: true,
    instructions: 'Implement and verify',
    budget: 2,
    repo: 'local',
  }
}

// Use real SQLite, event replay, and the local CLI fixture. Only the goal save
// is faulted. A restart discards all in-memory loop and supervisor state.
function workspace(file: string, fail: (goal: Goal) => boolean = () => false) {
  const db = openStore('.', file)
  const runner = supervisor('.', resolve('tests/fixtures/codex'), db)
  const calls: string[] = []
  const loop = createLoops(
    {
      goals: db.goals,
      saveGoal(g) {
        if (fail(g)) throw Error('Injected checkpoint failure')
        db.saveGoal(g)
      },
    },
    {
      find: runner.find,
      start(request, id) {
        assert.ok(id)
        const intent = db.goals()[0].steps.at(-1)
        assert.equal(intent?.job, id)
        assert.equal(intent?.outcome, undefined)
        calls.push(id)
        if (intent?.role === 'Tester') {
          assert.equal(request.access, 'read-only')
          assert.equal(request.model, intent.agent === 'Unit' ? 'unit-model' : 'integration-model')
          assert.equal(request.effort, intent.agent === 'Unit' ? 'low' : 'high')
        }
        return runner.start(request, id)
      },
    },
  )
  async function finishTurn(goal: Goal) {
    const job = runner.find(goal.steps.at(-1)?.job)
    assert.ok(job)
    while (!job.done) await once(job.updates, 'update')
    return job
  }
  return {
    db,
    calls,
    finishTurn,
    handle: loop.handle,
    close() {
      loop.close()
      runner.close()
      db.close()
    },
  }
}

test(
  'durable Builder completion survives a failed goal save and restart without repeating work',
  { timeout: 12000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-checkpoint-'))
    const file = join(dir, 'factory.sqlite')
    let fault = true
    let session = workspace(file, (g) => fault && g.steps.at(-1)?.outcome === 'completed')
    t.after(() => {
      session.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const [g] = session.handle({ action: 'start', input: input() })
    const job = await session.finishTurn(g)
    await nextTick()
    assert.equal(job.access, 'workspace-write')
    assert.equal(session.db.find(job.id)?.outcome, 'completed')
    assert.equal(g.status, 'blocked')
    assert.equal(session.db.goals()[0].steps[0].outcome, undefined)
    // A resume while storage is unavailable can't start a second Builder or a Tester.
    session.handle({ action: 'resume', id: g.id, guidance: '' })
    await nextTick()
    assert.deepEqual(session.calls, [job.id])
    session.close()

    fault = false
    session = workspace(file)
    const [restored] = session.handle({ action: 'list' })
    assert.equal(restored.status, 'blocked')
    assert.equal(restored.slot, 1)
    assert.equal(restored.steps[0].job, job.id)
    assert.ok(!session.db.find(job.id)?.thread)
    assert.equal(JSON.parse(session.db.events(job.id)[0]).ephemeral, true)
    assert.deepEqual(restored.steps[0].commands, ['pnpm test'])
    assert.equal(restored.steps[0].evidence?.length, 1)
    assert.deepEqual(session.calls, [])
    session.handle({ action: 'resume', id: g.id, guidance: 'Recheck the boundary' })
    const second = restored.steps[1]
    assert.equal(second.agent, 'Unit')
    assert.match(second.prompt, /Recheck the boundary/)
    assert.deepEqual(session.calls, [second.job])
    session.handle({ action: 'stop', id: g.id })
  },
)

test(
  'restart after the next slot is durable cancels the queued dispatch and preserves the slot',
  { timeout: 8000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-queued-'))
    const file = join(dir, 'factory.sqlite')
    const original = workspace(file)
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const [goal] = original.handle({ action: 'start', input: input() })
    const job = await original.finishTurn(goal)
    // The synchronous completion listener has saved the new slot, but the
    // setImmediate callback that dispatches the next job hasn't run yet.
    const [saved] = original.db.goals()
    assert.equal(saved.slot, 1)
    assert.equal(saved.steps[0].outcome, 'completed')
    original.close()
    const restored = workspace(file)
    try {
      await nextTick()
      assert.deepEqual(original.calls, [job.id])
      assert.deepEqual(restored.calls, [])
      const [recovered] = restored.handle({ action: 'list' })
      assert.equal(recovered.status, 'blocked')
      assert.equal(recovered.steps.length, 1)
      assert.equal(recovered.steps[0].job, job.id)
      restored.handle({ action: 'resume', id: goal.id, guidance: '' })
      assert.equal(recovered.steps[1].agent, 'Unit')
      assert.deepEqual(restored.calls, [recovered.steps[1].job])
    } finally {
      restored.close()
    }
  },
)

test(
  'a lost final Reviewer checkpoint cannot expose acceptance or dispatch another turn',
  { timeout: 12000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-verdict-'))
    const file = join(dir, 'factory.sqlite')
    let session = workspace(file, (g) => g.status === 'review')
    t.after(() => {
      session.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const [g] = session.handle({ action: 'start', input: input() })
    for (let i = 0; i < 8; i++) {
      assert.equal(g.steps.length, i + 1)
      await session.finishTurn(g)
      await nextTick()
    }
    const order = ['Builder', 'Unit', 'Integration', 'Reviewer']
    assert.deepEqual(
      g.steps.map((s) => s.agent),
      [...order, ...order],
    )
    assert.equal(g.status, 'blocked')
    assert.equal(session.db.goals()[0].status, 'running')
    assert.equal(session.db.find(g.steps[7].job)?.outcome, 'completed')
    session.handle({ action: 'resume', id: g.id, guidance: '' })
    await nextTick()
    assert.equal(g.status, 'blocked')
    assert.equal(session.calls.length, 8)
    assert.equal(new Set(session.calls).size, 8)
    const calls = session.calls.slice()
    session.close()
    session = workspace(file)
    const [restored] = session.handle({ action: 'list' })
    assert.equal(restored.status, 'review')
    assert.equal(session.db.goals()[0].status, 'review')
    assert.deepEqual(
      restored.steps.map((s) => s.job),
      calls,
    )
    assert.equal(
      restored.steps[7].summary,
      'Confirmed.\nCHECK 1 PASS Verified fixture output.\nVERDICT: PASS',
    )
    assert.throws(
      () => session.handle({ action: 'resume', id: g.id, guidance: '' }),
      /no longer active/,
    )
    assert.deepEqual(session.calls, [])
  },
)

test(
  'intent save failure between Testers stops dispatch until explicit resume',
  { timeout: 8000 },
  async (t) => {
    let fail = true
    const w = workspace(':memory:', (g) => fail && g.steps.length === 3)
    t.after(w.close)
    const [g] = w.handle({ action: 'start', input: input() })
    await w.finishTurn(g)
    await nextTick()
    assert.equal(g.steps[1].agent, 'Unit')
    await w.finishTurn(g)
    await nextTick()
    assert.equal(g.status, 'blocked')
    assert.equal(g.slot, 2)
    assert.equal(w.calls.length, 2)
    assert.equal(w.db.goals()[0].steps.length, 2)
    fail = false
    w.handle({ action: 'resume', id: g.id, guidance: '' })
    assert.equal(g.steps[2].agent, 'Integration')
    assert.equal(w.calls.length, 3)
    w.handle({ action: 'stop', id: g.id })
  },
)

test(
  'pause, resume and stop win races against scheduled dispatch',
  { timeout: 8000 },
  async (t) => {
    const w = workspace(':memory:')
    t.after(w.close)
    const [g] = w.handle({ action: 'start', input: input() })
    await w.finishTurn(g)
    w.handle({ action: 'pause', id: g.id })
    w.handle({ action: 'resume', id: g.id, guidance: '' })
    assert.throws(() => w.handle({ action: 'resume', id: g.id, guidance: '' }), /Wait/)
    await nextTick()
    assert.equal(g.status, 'running')
    assert.equal(w.calls.length, 2)
    w.handle({ action: 'pause', id: g.id })
    await w.finishTurn(g)
    await nextTick()
    assert.equal(g.status, 'paused')
    assert.equal(g.slot, 2)
    assert.equal(w.calls.length, 2)
    w.handle({ action: 'resume', id: g.id, guidance: '' })
    await w.finishTurn(g)
    w.handle({ action: 'stop', id: g.id })
    await nextTick()
    assert.equal(w.calls.length, 3)
    assert.equal(w.db.goals()[0].status, 'stopped')
  },
)

test('a reserved intent with no journal after restart cannot start work by itself', async (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const loop = createLoops(
    {
      goals: db.goals,
      saveGoal: (g) => {
        // Simulate losing the process after reservation but before supervisor start.
        if (g.status === 'blocked') throw Error('Storage offline')
        db.saveGoal(g)
      },
    },
    {
      find: () => undefined,
      start() {
        throw Error('Dispatch unavailable')
      },
    },
  )
  const [before] = loop.handle({ action: 'start', input: input() })
  assert.equal(before.status, 'blocked')
  const [saved] = db.goals()
  assert.equal(saved.steps.length, 1)
  assert.equal(db.find(saved.steps[0].job), undefined)
  loop.close()
  const runner = supervisor('.', resolve('tests/fixtures/codex'), db)
  const restarted = createLoops(db, runner)
  try {
    const [after] = restarted.handle({ action: 'list' })
    assert.equal(after.status, 'blocked')
    assert.equal(after.steps.length, 0)
    await nextTick()
    assert.equal(runner.activeCount(), 0)
    restarted.handle({ action: 'resume', id: after.id, guidance: '' })
    assert.equal(after.steps.length, 1)
    assert.equal(after.steps[0].role, 'Builder')
    assert.equal(runner.activeCount(), 1)
  } finally {
    restarted.close()
    runner.close()
  }
})

test('partial Builder journal with an agent reply does not authorize the next step', async (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const loop = createLoops(db, {
    find: () => undefined,
    start(request, id) {
      assert.ok(id)
      db.start(id, request.access)
      db.append(
        id,
        0,
        JSON.stringify({
          type: 'item.completed',
          item: { type: 'agent_message', text: 'Looks finished' },
        }),
        undefined,
        'running',
      )
      return {
        id,
        access: request.access,
        events: [],
        done: false,
        updates: new EventEmitter(),
        outcome: 'running',
        stop() {},
      }
    },
  })
  const [before] = loop.handle({ action: 'start', input: input() })
  loop.close()
  const runner = supervisor('.', resolve('tests/fixtures/codex'), db)
  const restarted = createLoops(db, runner)
  try {
    const [goal] = restarted.handle({ action: 'list' })
    assert.equal(goal.steps[0].job, before.steps[0].job)
    assert.equal(goal.status, 'blocked')
    assert.match(goal.note, /Inspect the working tree/)
    assert.equal(goal.steps[0].summary, 'Looks finished')
    assert.equal(goal.steps[0].outcome, 'interrupted')
    assert.equal(goal.slot, 0)
    assert.equal(runner.activeCount(), 0)
    restarted.handle({
      action: 'resume',
      id: goal.id,
      guidance: 'Inspect the partial changes first.',
    })
    assert.equal(goal.steps[1].role, 'Builder')
    assert.notEqual(goal.steps[1].job, goal.steps[0].job)
    assert.match(goal.steps[1].prompt, /Inspect the partial changes first/)
  } finally {
    restarted.close()
    runner.close()
  }
})

test('a failed stop checkpoint cannot convert a stopped goal into a resumable job', async (t) => {
  let fault = true
  const w = workspace(':memory:', (g) => {
    if (fault && g.status === 'stopped') {
      fault = false
      return true
    }
    return false
  })
  t.after(w.close)
  const [g] = w.handle({ action: 'start', input: input() })
  w.handle({ action: 'stop', id: g.id })
  await nextTick()
  assert.equal(g.status, 'stopped')
  assert.equal(w.db.goals()[0].status, 'stopped')
  assert.throws(() => w.handle({ action: 'resume', id: g.id, guidance: '' }), /no longer active/)
  assert.equal(w.calls.length, 1)
})

test(
  'Team steering persists across pause and restart without replacing the active job',
  { timeout: 8000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-guide-'))
    const file = join(dir, 'factory.sqlite')
    let session = workspace(file)
    t.after(() => {
      session.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const [goal] = session.handle({ action: 'start', input: input() })
    const builder = goal.steps[0]
    const original = builder.prompt
    const guide = {
      action: 'guide',
      id: goal.id,
      job: builder.job,
      guidance: '  Check offline edits.  ',
    }
    const [updated] = session.handle(guide)
    assert.equal(updated.status, 'running')
    assert.deepEqual(updated.feedback, ['Check offline edits.'])
    assert.deepEqual(session.db.goals()[0].feedback, updated.feedback)
    assert.equal(updated.steps[0].prompt, original)
    assert.deepEqual(session.calls, [builder.job])
    assert.throws(
      () => session.handle({ ...guide, guidance: 'Check offline edits.' }),
      /already sent/,
    )
    const replies = ['Check reconnect.', 'Try a conflict.', 'Run each case twice.']
    for (const guidance of replies) session.handle({ ...guide, guidance })
    session.handle({ action: 'pause', id: goal.id })
    assert.throws(() => session.handle({ ...guide, guidance: 'While paused' }), /no longer active/)
    assert.equal((await session.finishTurn(goal)).outcome, 'completed')
    await nextTick()
    assert.deepEqual(session.calls, [builder.job])
    session.close()
    session = workspace(file)
    const [restored] = session.handle({ action: 'list' })
    const receipts = () => buildFeed(restored.repo, [], [], [restored]).filter((p) => p.guidance)
    assert.equal(receipts().length, 4)
    assert.ok(
      receipts().every(
        (p) =>
          p.guidance?.status === 'On hold' && p.channel === 'goals' && p.parent === builder.job,
      ),
    )
    assert.deepEqual(restored.feedback, ['Check offline edits.', ...replies])
    assert.equal(restored.status, 'paused')
    assert.deepEqual(session.calls, [])
    session.handle({ action: 'resume', id: goal.id, guidance: 'Cover reconnect too.' })
    const unit = restored.steps[1]
    assert.equal(unit.agent, 'Unit')
    assert.deepEqual(unit.guidanceRange, [0, 5])
    assert.ok(
      receipts().every((p) => p.guidance?.status === 'In ' + sessionCode(unit.id) + ' brief'),
    )
    assert.match(unit.prompt, /Operator guidance: Check offline edits\./)
    for (const reply of replies) assert.ok(unit.prompt.includes('Operator guidance: ' + reply))
    assert.match(unit.prompt, /Operator guidance: Cover reconnect too\./)
    assert.throws(() => session.handle({ ...guide, guidance: 'Stale message' }), /no longer active/)
    assert.deepEqual(session.calls, [unit.job])
    session.handle({ action: 'stop', id: goal.id })
  },
)

test(
  'invalid and failed Team messages leave the active turn unchanged and can be retried',
  { timeout: 8000 },
  async (t) => {
    let fault = true
    const w = workspace(':memory:', (g) => fault && g.feedback.length > 0)
    t.after(w.close)
    const [goal] = w.handle({ action: 'start', input: input() })
    const { job } = goal.steps[0]
    const guide = { action: 'guide', id: goal.id, job, guidance: 'x'.repeat(4000) }
    for (const guidance of ['', '  \t\n', 'x'.repeat(4001)]) {
      assert.throws(() => w.handle({ ...guide, guidance }), { name: 'ZodError' })
    }
    assert.throws(() => w.handle({ ...guide, job: 'other' }), /no longer active/)
    assert.throws(() => w.handle(guide), /Injected checkpoint failure/)
    assert.deepEqual(goal.feedback, [])
    assert.deepEqual(w.db.goals()[0].feedback, [])
    assert.equal(goal.status, 'running')
    assert.deepEqual(w.calls, [job])
    fault = false
    w.handle(guide)
    const more = ['y'.repeat(4000), 'z'.repeat(4000)]
    for (const guidance of more) w.handle({ ...guide, guidance })
    assert.throws(() => w.handle({ ...guide, guidance: 'Overflow' }), /full/)
    assert.equal((await w.finishTurn(goal)).outcome, 'completed')
    // The supervisor is done but the queued Tester has not started yet.
    assert.throws(() => w.handle({ ...guide, guidance: 'Too late' }), /no longer active/)
    await nextTick()
    assert.deepEqual(w.calls, [job, goal.steps[1].job])
    assert.equal(goal.steps[1].agent, 'Unit')
    assert.ok(goal.steps[1].prompt.includes(guide.guidance))
    assert.deepEqual(goal.feedback, [guide.guidance, ...more])
    for (const text of more) assert.ok(goal.steps[1].prompt.includes(text))
    w.handle({ ...guide, job: goal.steps[1].job, guidance: 'Budget resets for the next turn.' })
    w.handle({ action: 'stop', id: goal.id })
  },
)

test(
  'only a Reviewer with another possible cycle accepts Team steering',
  { timeout: 12000 },
  async (t) => {
    const w = workspace(':memory:')
    t.after(w.close)
    const [goal] = w.handle({ action: 'start', input: input() })
    for (let i = 0; i < 8; i++) {
      const step = goal.steps[i]
      const guide = {
        action: 'guide',
        id: goal.id,
        job: step.job,
        guidance: 'Check retries in the revision.',
      }
      if (i === 3) {
        assert.equal(step.role, 'Reviewer')
        w.handle(guide)
      }
      if (i >= 4) assert.ok(step.prompt.includes(guide.guidance))
      if (i === 7) {
        assert.equal(step.role, 'Reviewer')
        assert.throws(() => w.handle({ ...guide, guidance: 'No next turn' }), /final review/)
      }
      assert.equal(w.calls.length, i + 1)
      assert.equal((await w.finishTurn(goal)).outcome, 'completed')
      await nextTick()
    }
    assert.equal(goal.status, 'review')
    assert.equal(w.calls.length, 8)
    assert.equal(new Set(w.calls).size, 8)
    assert.deepEqual(goal.feedback, ['Check retries in the revision.'])
    assert.throws(
      () =>
        w.handle({ action: 'guide', id: goal.id, job: goal.steps[7].job, guidance: 'Too late' }),
      /no longer active/,
    )
  },
)

test(
  'a late Team check survives a lost Reviewer checkpoint and cannot inherit a passing verdict',
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'team-check-recovery-'))
    const file = join(dir, 'factory.sqlite')
    let w = workspace(file, (g) => g.steps[3]?.outcome === 'completed')
    t.after(() => {
      w.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const [g] = w.handle({
      action: 'start',
      input: { ...input(), title: 'Exercise agent flow fixture' },
    })
    for (let i = 0; i < 3; i++) {
      await w.finishTurn(g)
      await nextTick()
    }
    const reviewer = g.steps[3]
    assert.equal(reviewer.role, 'Reviewer')
    const guidance = 'Check boundary rounding'
    const action = { action: 'require-check', id: g.id, job: reviewer.job, guidance }
    w.handle(action)
    await w.finishTurn(g)
    await nextTick()
    assert.equal(g.status, 'blocked')
    assert.equal(w.db.find(reviewer.job)?.outcome, 'completed')
    w.close()
    w = workspace(file)
    const [restored] = w.handle({ action: 'list' })
    assert.equal(restored.status, 'blocked')
    assert.equal(restored.cycle, 2)
    assert.match(restored.steps[3].summary!, /VERDICT: PASS/)
    assert.deepEqual(
      restored.steps[3].criteria!.map((c) => c.state),
      ['pass', 'missing'],
    )
    assert.equal(w.calls.length, 0)
    const receipt = () => buildFeed('local', [], [], [restored]).find((p) => p.guidance)?.guidance
    assert.equal(receipt()?.check, 'Awaiting evidence')
    assert.equal(receipt()?.status, 'On hold')
    w.handle({ action: 'resume', id: g.id, guidance: '' })
    for (let i = 4; i < 8; i++) {
      assert.ok(restored.steps[i].prompt.includes(guidance))
      await w.finishTurn(restored)
      await nextTick()
    }
    assert.equal(restored.status, 'review')
    assert.equal(receipt()?.check, 'Passed')
    assert.equal(receipt()?.status, 'In ' + sessionCode(restored.steps[4].id) + ' brief')
    assert.equal(w.calls.length, 4)
    assert.ok(!w.calls.includes(reviewer.job))
    assert.deepEqual(restored.feedback, [guidance])
  },
)

test('only one window can claim a paused review across Team and Goals', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const job = crypto.randomUUID()
  const paused: Goal = {
    ...input(),
    reviewBuilders: true,
    status: 'paused',
    title: 'Compare tax',
    id: 'tax',
    started: 1,
    budget: 3,
    cycle: 2,
    next: 'Reviewer',
    slot: 3,
    feedback: [],
    note: 'Repeated failure',
    stall: { job, evidence: 'Failed twice' },
    steps: [
      {
        id: 13,
        role: 'Reviewer',
        cycle: 2,
        slot: 3,
        job,
        started: 1,
        commands: [],
        files: [],
        prompt: '',
        failed: 0,
        outcome: 'completed',
      },
    ],
  }
  db.saveGoal(paused)
  const launch = () =>
    createLoops(db, {
      find: () => undefined,
      start() {
        throw Error('unexpected launch')
      },
    })
  const a = launch(),
    b = launch(),
    c = launch()
  for (const loop of [a, b, c]) {
    t.after(() => loop.close())
    assert.equal(loop.handle({ action: 'list' })[0].stall?.job, job)
  }
  const request = {
    action: 'retry-stall',
    job,
    id: paused.id,
    receipt: crypto.randomUUID(),
    guidance: 'Verify before editing.',
  }
  a.handle(request)
  const claimed = db.goals()[0]
  assert.equal(claimed.cycle, 3)
  assert.equal(claimed.proposal?.access, 'workspace-write')
  assert.throws(() => b.handle({ ...request, receipt: crypto.randomUUID() }), /changed/)
  assert.throws(
    () => c.handle({ action: 'resume', job, id: paused.id, guidance: 'stale' }),
    /changed/,
  )
  assert.deepEqual(db.goals()[0], claimed)
  const reopened = launch()
  t.after(() => reopened.close())
  const [replayed] = reopened.handle(request)
  assert.equal(replayed.proposal?.id, claimed.proposal?.id)
  assert.deepEqual(replayed.feedback, [request.guidance])
})

test('concurrent extensions preserve the original launch receipt and require the same Builder approval after restart', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const brief = { ...input(), reviewBuilders: true }
  const job = crypto.randomUUID()
  const requestId = crypto.randomUUID()
  const initial: Goal = {
    ...brief,
    requestId,
    status: 'exhausted',
    id: 'limited',
    started: 1,
    cycle: 2,
    next: 'Reviewer',
    slot: 3,
    feedback: [],
    note: 'Cycle limit reached',
    steps: [
      {
        id: 13,
        role: 'Reviewer',
        cycle: 2,
        slot: 3,
        job,
        started: 1,
        commands: [],
        files: [],
        prompt: '',
        failed: 0,
        outcome: 'completed',
        verification: { state: 'failed', reason: 'Needs changes' },
      },
    ],
  }
  db.saveGoal(initial)
  let calls = 0
  function open() {
    const loop = createLoops(db, {
      find: () => undefined,
      start() {
        calls++
        throw Error('unexpected dispatch')
      },
    })
    t.after(() => loop.close())
    loop.handle({ action: 'list' })
    return loop
  }
  const a = open(),
    b = open()
  const request = {
    action: 'extend-cycle',
    id: initial.id,
    budget: 2,
    receipt: crypto.randomUUID(),
    guidance: 'Recheck failure',
    job,
  }
  const [extended] = a.handle(request)
  assert.equal(extended.proposal?.access, 'workspace-write')
  assert.equal(extended.budget, 3)
  assert.ok(extended.proposal?.prompt.includes(request.guidance))
  assert.throws(() => b.handle({ ...request, receipt: crypto.randomUUID() }), /changed/)
  const c = open()
  assert.equal(c.handle(request)[0].proposal?.id, extended.proposal?.id)
  const start = { action: 'start', requestId, input: brief }
  assert.equal(c.handle(start)[0].id, initial.id)
  assert.throws(
    () => c.handle({ ...start, input: { ...brief, budget: 3 } }),
    /different goal input/,
  )
  assert.deepEqual(db.goals()[0].feedback, [request.guidance])
  assert.equal(calls, 0)
})
