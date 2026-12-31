import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as tick } from 'node:timers/promises'
import test from 'node:test'
import { advance, createLoops, results } from '../server/codex/loop.ts'
import { goalPhase, goalTransition, type Goal, type Step } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'
import type { Job } from '../server/harness.ts'

const failure = 'discount cannot create debt · -10 !== 0'
const summary = JSON.stringify({
  type: 'item.completed',
  item: { type: 'agent_message', text: 'Repair the boundary.\nVERDICT: REVISE' },
})
function step(cycle: number, slot: number, output = ''): Step {
  const id = cycle * 10 + slot
  const role = slot === 0 ? 'Builder' : slot === 3 ? 'Reviewer' : 'Tester'
  const s: Step = {
    id,
    job: 'turn-' + id,
    cycle,
    role,
    slot,
    started: 0,
    files: [],
    commands: [],
    failed: 0,
    prompt: '',
  }
  const events = [summary]
  if (role === 'Tester')
    events.unshift(
      JSON.stringify({
        type: 'item.completed',
        item: {
          type: 'command_execution',
          command: 'pnpm test',
          exit_code: output ? 1 : 0,
          aggregated_output: output || 'Tests passed',
        },
      }),
    )
  results({ outcome: 'completed', events }, s)
  return s
}
function setup(): Goal {
  const pipeline = freezeTeam(standard, [])
  const [, builder, tester, reviewer] = pipeline.steps
  pipeline.steps = [builder, tester, tester, reviewer]
  return {
    id: 'x',
    title: 'Ship',
    repo: 'repair',
    write: false,
    instructions: 'Fix ledger',
    pipeline,
    checks: ['No debt'],
    started: 0,
    status: 'running',
    cycle: 2,
    slot: 3,
    next: 'Reviewer',
    feedback: [],
    budget: 3,
    note: '',
    steps: [
      step(1, 0),
      step(1, 1),
      step(1, 2, failure + ' (1.5ms)'),
      step(1, 3),
      step(2, 0),
      step(2, 1),
      step(2, 2, failure + ' (2.7ms)'),
      { ...step(2, 3), outcome: undefined, summary: undefined },
    ],
  }
}

test('same failing slot and assertion pause before spending the next cycle', () => {
  const g = setup()
  assert.ok(advance(g, step(2, 3)))
  assert.equal(goalPhase(g), 'paused')
  assert.equal(g.cycle, 2)
  assert.equal(g.stall?.job, 'turn-23')
  assert.match(g.stall!.evidence, /Tester 2 · SF-12 → SF-22/)
  assert.ok(g.stall!.evidence.includes(failure))
  assert.match(g.note, /fix the blocker/)
  assert.equal(goalTransition(g, 'dispatch'), undefined)
  assert.equal(advance(g, step(2, 3)), false)
})

test('passing checks, diagnostics, changed files, missing reports and successful retries distinguish progress', () => {
  const changes: Record<string, (g: Goal) => void> = {
    passing: (g) => {
      g.steps[2] = step(1, 2)
      g.steps[6] = step(2, 2)
    },
    different: (g) => {
      g.steps[6] = step(2, 2, 'failed to connect')
    },
    freshCheck: (g) => {
      g.steps[6].commands.push('git diff --check')
    },
    differentCommand: (g) => {
      g.steps[6] = step(2, 2, failure)
      g.steps[6].evidence![0] = g.steps[6].evidence![0].replace('pnpm test', 'pnpm build')
    },
    improved: (g) => {
      g.steps[1] = step(1, 1, 'unrelated failure')
    },
    patch: (g) => {
      g.steps[4].files = ['ledger.mjs']
    },
    missing: (g) => {
      g.steps[2].evidence = []
    },
    stale: (g) => {
      g.steps[6].job = g.steps[2].job
    },
    retry: (g) => {
      g.steps.splice(7, 0, { ...step(2, 2), job: 'retry' })
    },
    differentSlot: (g) => {
      g.steps[5] = step(2, 1, failure)
      g.steps[6] = step(2, 2)
    },
  }
  for (const [label, mutate] of Object.entries(changes)) {
    const g = setup()
    mutate(g)
    assert.ok(advance(g, step(2, 3)), label)
    assert.equal(g.status, 'running', label)
    assert.equal(g.cycle, 3, label)
    assert.equal(g.stall, undefined, label)
  }
})

test('last allowed cycle exhausts even for the same failure; successful review takes precedence', () => {
  const g = setup()
  g.budget = 2
  assert.equal(goalTransition(g, 'stall'), undefined)
  advance(g, step(2, 3))
  assert.equal(g.status, 'exhausted')
  assert.equal(goalTransition(g, 'resume'), undefined)
  const pass = setup()
  pass.steps[6] = step(2, 2)
  advance(pass, { ...step(2, 3), summary: 'VERDICT: PASS' })
  assert.equal(pass.status, 'review')
})

function recovery(initial = setup()) {
  let saved = initial
  let lose = false
  let offline = false
  const calls: string[] = []
  const reviewer: Job = {
    id: 'turn-23',
    access: 'read-only',
    done: true,
    outcome: 'completed',
    events: [summary],
    updates: new EventEmitter(),
    stop() {},
  }
  const start = () =>
    createLoops(
      {
        goals: () => [structuredClone(saved)],
        saveGoal: (g) => {
          if (offline) throw Error('offline')
          saved = structuredClone(g)
          if (lose) throw Error('ack lost')
        },
      },
      {
        find: (id) => (id === reviewer.id ? reviewer : undefined),
        start: (req, id) => {
          calls.push(req.prompt)
          return {
            ...reviewer,
            id: id!,
            done: false,
            outcome: 'running',
            events: [],
            updates: new EventEmitter(),
          }
        },
      },
    )
  return {
    start,
    calls,
    lose: () => {
      lose = true
    },
    fail: (fault: boolean) => {
      offline = fault
    },
  }
}

test('replay, failed resume write, stale clicks and a deliberate bounded resume dispatch exactly one Builder', async () => {
  const f = recovery()
  const first = f.start()
  assert.equal(first.handle({ action: 'list' })[0].status, 'paused')
  first.close()
  const loop = f.start()
  const [g] = loop.handle({ action: 'list' })
  const resume = { action: 'resume', id: g.id, job: 'turn-23', guidance: 'Inspect the sign first' }
  assert.throws(() => loop.handle({ ...resume, job: 'turn-13' }), /changed/)
  assert.throws(() => loop.handle({ ...resume, job: undefined }), /changed/)
  f.fail(true)
  assert.throws(() => loop.handle(resume), /offline/)
  assert.equal(g.status, 'paused')
  assert.equal(g.cycle, 2)
  assert.deepEqual(g.feedback, [])
  assert.deepEqual(f.calls, [])
  f.fail(false)
  loop.handle(resume)
  await tick()
  assert.equal(g.cycle, 3)
  assert.equal(g.next, 'Builder')
  assert.equal(g.stall, undefined)
  assert.equal(f.calls.length, 1)
  assert.match(f.calls[0], /Inspect the sign first/)
  assert.throws(() => loop.handle(resume), /Wait/)
  loop.close()
})

test('retrying a lost pause checkpoint cannot authorize another cycle', () => {
  const f = recovery()
  f.fail(true)
  const loop = f.start()
  const [g] = loop.handle({ action: 'list' })
  assert.equal(goalPhase(g), 'recovering')
  f.fail(false)
  loop.handle({ action: 'resume', id: g.id, guidance: '' })
  assert.equal(g.status, 'paused')
  assert.equal(g.cycle, 2)
  assert.equal(g.stall?.job, 'turn-23')
  assert.deepEqual(f.calls, [])
  loop.handle({ action: 'stop', id: g.id })
  assert.throws(
    () => loop.handle({ action: 'resume', id: g.id, job: 'turn-23', guidance: '' }),
    /no longer active/,
  )
  loop.close()
})

test('a long common stack cannot hide unrelated failing assertions', () => {
  const g = setup()
  const stack = '\n    at node:internal/test_runner'.repeat(140)
  g.steps[2] = step(1, 2, failure + stack)
  g.steps[6] = step(2, 2, 'a different assertion' + stack)
  advance(g, step(2, 3))
  assert.equal(g.status, 'running')
  assert.equal(g.cycle, 3)
})

const retry = {
  action: 'retry-stall',
  id: 'x',
  job: 'turn-23',
  receipt: crypto.randomUUID(),
  guidance: 'Check the rounding first.',
}

test('Team retry pins one paused review, rejects stale jobs and replays only the same receipt', () => {
  const f = recovery()
  const loop = f.start()
  const [g] = loop.handle({ action: 'list' })
  assert.equal(goalTransition(g, 'retry-stall'), 'paused')
  for (const changed of [
    { job: 'turn-13' },
    { from: { repo: 'repair', channel: 'general', root: 'other' } },
    { guidance: '  ' },
  ]) {
    assert.throws(() => loop.handle({ ...retry, ...changed }))
  }
  f.fail(true)
  assert.throws(() => loop.handle(retry), /offline/)
  assert.equal(g.stall?.job, retry.job)
  assert.deepEqual(f.calls, [])
  f.fail(false)
  loop.handle(retry)
  assert.equal(g.cycle, 3)
  assert.equal(g.guides?.[0].retry, true)
  assert.equal(g.guides?.[0].receipt, retry.receipt)
  assert.deepEqual(g.feedback, [retry.guidance])
  assert.equal(goalTransition(g, 'retry-stall'), undefined)
  assert.equal(f.calls.length, 1)
  assert.match(f.calls[0], /Check the rounding first/)
  loop.handle(retry)
  assert.throws(() => loop.handle({ ...retry, receipt: crypto.randomUUID() }), /changed/)
  assert.throws(() => loop.handle({ ...retry, guidance: 'different' }), /another decision/)
  assert.equal(f.calls.length, 1)
  loop.close()
})

test('unconfirmed retry persistence never launches or advances a second cycle', () => {
  const f = recovery()
  const loop = f.start()
  const [g] = loop.handle({ action: 'list' })
  f.lose()
  assert.throws(() => loop.handle(retry), /ack lost/)
  assert.equal(g.cycle, 3)
  assert.equal(g.status, 'paused')
  assert.equal(g.stall, undefined)
  loop.handle(retry)
  assert.deepEqual(f.calls, [])
  loop.close()
  const reopened = f.start()
  const [stored] = reopened.handle(retry)
  assert.equal(stored.feedback.length, 1)
  assert.deepEqual(f.calls, [])
  reopened.close()
})

test('directed retry still requires Builder approval for a gated write', () => {
  const f = recovery({ ...setup(), write: true, reviewBuilders: true })
  const loop = f.start()
  const [g] = loop.handle(retry)
  assert.equal(goalPhase(g), 'approval')
  assert.equal(g.proposal?.access, 'workspace-write')
  assert.match(g.proposal!.prompt, /Check the rounding first/)
  loop.handle(retry)
  assert.deepEqual(f.calls, [])
  loop.close()
})

function exhausted() {
  const g = { ...setup(), budget: 2 }
  assert.ok(advance(g, step(2, 3)))
  assert.equal(g.status, 'exhausted')
  return g
}
const extend = { ...retry, action: 'extend-cycle', budget: 2 }
test('one explicit extension carries forward the failed suite and only credits the exact new brief', () => {
  const original = exhausted()
  const f = recovery(original)
  const loop = f.start()
  for (const bad of [
    { budget: 1 },
    { job: 'turn-13' },
    { guidance: '  ' },
    { from: { repo: 'repair', channel: 'goals', root: 'missing' } },
  ])
    assert.throws(() => loop.handle({ ...extend, ...bad }))
  f.fail(true)
  assert.throws(() => loop.handle(extend), /offline/)
  assert.equal(loop.handle({ action: 'list' })[0].budget, 2)
  f.fail(false)
  const [g] = loop.handle(extend)
  assert.equal(g.cycle, 3)
  assert.equal(g.budget, 3)
  assert.equal(g.guides?.[0].extensionFrom, 2)
  assert.equal(g.steps.at(-1)?.directionReceipt, extend.receipt)
  assert.equal(f.calls.length, 1)
  assert.match(f.calls[0], /Failed suite · "pnpm test"/)
  assert.match(f.calls[0], /Cycle 3 of 3/)
  assert.ok(f.calls[0].includes(extend.guidance))
  loop.handle(extend)
  for (const bad of [
    { budget: 1 },
    { job: 'turn-13' },
    { guidance: 'different' },
    { receipt: crypto.randomUUID() },
  ])
    assert.throws(() => loop.handle({ ...extend, ...bad }))
  assert.throws(() => loop.handle(retry))
  assert.equal(f.calls.length, 1)
  loop.close()
})
test('extension is unavailable at the hard cap, for unverified history, plateaus and active deliveries', () => {
  const g = exhausted()
  assert.equal(goalTransition(g, 'extend-cycle'), 'paused')
  for (const invalid of [
    { ...g, budget: 3 },
    { ...g, budget: 5, cycle: 5, steps: [{ ...g.steps.at(-1)!, cycle: 5 }] },
    { ...g, steps: [...g.steps, g.steps.at(-1)!] },
    { ...g, steps: [{ ...g.steps.at(-1)!, verification: undefined }] },
    { ...g, pipeline: { ...g.pipeline!, flow: { kind: 'climb' } } },
    ...(['running', 'stopped', 'review', 'blocked', 'paused'] as const).map((status) => ({
      ...g,
      status,
    })),
  ])
    assert.equal(goalTransition(invalid as Goal, 'extend-cycle'), undefined)
})
test('lost extension acknowledgement holds the new cycle paused until explicit resume', () => {
  const f = recovery(exhausted())
  const loop = f.start()
  f.lose()
  assert.throws(() => loop.handle(extend), /ack lost/)
  loop.close()
  const restored = f.start()
  const [g] = restored.handle(extend)
  assert.equal(g.status, 'paused')
  assert.equal(g.budget, 3)
  assert.equal(g.guides?.length, 1)
  assert.equal(f.calls.length, 0)
  restored.close()
})

test('open-ended goals can proceed past cycle five without losing stall and stop controls', () => {
  const g = setup()
  g.budget = null
  g.cycle = 5
  g.steps = [
    step(5, 0),
    step(5, 1),
    step(5, 2, failure),
    { ...step(5, 3), outcome: undefined, summary: undefined },
  ]
  assert.equal(goalTransition(g, 'exhausted'), undefined)
  assert.ok(advance(g, step(5, 3)))
  assert.equal(g.cycle, 6)
  assert.equal(g.status, 'running')
  assert.equal(g.next, 'Builder')
  g.steps.push(step(6, 0), step(6, 1), step(6, 2, failure), {
    ...step(6, 3),
    outcome: undefined,
    summary: undefined,
  })
  g.next = 'Reviewer'
  g.slot = 3
  assert.ok(advance(g, step(6, 3)))
  assert.equal(g.status, 'paused')
  assert.ok(g.stall)
  assert.equal(goalTransition(g, 'extend-cycle'), undefined)
  assert.equal(goalTransition(g, 'stop'), 'stopped')
})

function repeatedReview() {
  const g = setup()
  g.steps = []
  g.cycle = 1
  g.budget = null
  const review = (cycle: number) => ({
    ...step(cycle, 3),
    summary: 'CHECK 1 FAIL Subtotal goes negative.\nVERDICT: REVISE',
    criteria: [{ state: 'missing' as const }],
  })
  for (let cycle = 1; cycle <= 3; cycle++) {
    g.slot = 3
    g.next = 'Reviewer'
    g.steps.push(step(cycle, 0), step(cycle, 1), step(cycle, 2), {
      ...review(cycle),
      outcome: undefined,
      summary: undefined,
    })
    if (cycle < 3) {
      assert.ok(advance(g, review(cycle)))
      assert.equal(g.steps.at(-1)?.acceptanceRetry, cycle === 1 ? 'continue' : 'pivot')
    }
  }
  g.steps[8].recheck = { reviewJob: g.steps[7].job, numbers: [1], offset: 0 }
  return { g, review: review(3) }
}

test('an unchanged failed acceptance report stalls once after a different approach was requested', () => {
  const { g, review } = repeatedReview()
  assert.ok(advance(g, review))
  assert.equal(goalPhase(g), 'paused')
  assert.equal(g.stall?.kind, 'acceptance')
  assert.match(g.stall!.evidence, /SF-13 → SF-23 → SF-33/)
  assert.match(g.stall!.evidence, /Criterion 1 · Subtotal goes negative/)
  assert.equal(advance(g, review), false)
  assert.equal(goalTransition(g, 'dispatch'), undefined)
})

test('acceptance stalls respect edits, operator guidance, evidence changes and incomplete records', () => {
  const changes: Record<string, (g: Goal, review: Step) => void> = {
    edit: (g) => {
      g.steps[8].files = ['price.mjs']
    },
    guidance: (g) => {
      g.feedback.push('Use the latest discount fixture')
    },
    fresh: (_, s) => {
      s.summary = 'CHECK 1 FAIL Total is now nonnegative but rounds incorrectly.\nVERDICT: REVISE'
    },
    missing: (_, s) => {
      s.summary = 'VERDICT: REVISE'
    },
    legacy: (g) => {
      delete g.steps[3].acceptanceRetry
    },
    wrongJob: (g) => {
      g.steps[7].job = g.steps[3].job
    },
    failedTest: (g) => {
      g.steps[9] = step(3, 1, failure)
    },
    missingReceipt: (g) => {
      delete g.steps[8].recheck
    },
    wrongCriterion: (g) => {
      g.steps[8].recheck!.numbers = [2]
    },
    skippedPivot: (g) => {
      g.steps[7].acceptanceRetry = 'continue'
    },
  }
  for (const [name, change] of Object.entries(changes)) {
    const { g, review } = repeatedReview()
    change(g, review)
    assert.ok(advance(g, review), name)
    assert.equal(g.cycle, 4, name)
    assert.equal(g.stall, undefined, name)
  }
})

test('a capped acceptance retry exhausts on its last cycle and a successful review wins', () => {
  for (const pass of [false, true]) {
    const { g, review } = repeatedReview()
    g.budget = 3
    if (pass) review.summary = 'CHECK 1 PASS Subtotal is zero.\nVERDICT: PASS'
    assert.ok(advance(g, review))
    assert.equal(g.status, pass ? 'review' : 'exhausted')
    assert.equal(g.stall, undefined)
  }
})

test('a skipped Lead case stops unlimited cycles only when the unresolved set stops shrinking', () => {
  for (const improving of [false, true]) {
    const g = setup()
    g.budget = null
    g.baselinePolicy = 'observed-v2'
    const names = ['checkout minimum', 'coupon']
    g.steps.unshift({
      ...step(1, 0),
      role: 'Lead',
      job: 'lead',
      suites: [{ command: 'pnpm test', state: 'failed', cases: names }],
    })
    for (const [i, st] of g.steps.entries()) {
      if (st.role !== 'Tester') continue
      const passed = step(st.cycle, st.slot!)
      passed.suites = [
        {
          command: 'pnpm test',
          state: 'passed',
          cases: improving && st.cycle === 2 ? ['coupon'] : [],
        },
      ]
      g.steps[i] = passed
    }
    assert.ok(advance(g, step(2, 3)))
    if (improving) assert.equal(g.cycle, 3)
    else assert.match(g.stall?.evidence ?? '', /Missing named pass · checkout minimum/)
  }
})
