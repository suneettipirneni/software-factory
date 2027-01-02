import { reviewJourneys } from '../server/production/productReview.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ProductionState, Ticket } from '../shared/production/contracts.ts'
import type { CandidateResult } from '../shared/production/candidates.ts'
import { lead } from '../server/production/lead.ts'
import { execute, type Execution } from '../server/production/run.ts'
import { runCandidates } from '../server/production/candidates.ts'
import { createLanding } from '../server/production/lander.ts'
import { prepareApproval, eligibleForApproval, approve } from '../server/production/approval.ts'
import { reviewPhase } from '../shared/production/productReview.ts'
import { reviewItems } from '../src/production/reviews.ts'
import { dispatch } from '../server/production/operations.ts'
import { acceptanceReport, testedChanges } from '../server/production/acceptance.ts'

function fixture(t: TestContext, html?: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-qa-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  function git(...args: string[]) {
    return execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@localhost',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim()
  }
  git('init', '-q')
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 0\n')
  writeFileSync(
    join(cwd, 'answer.test.cjs'),
    "require('node:test')('answer',()=>require('node:assert/strict').equal(require('./answer.cjs'),42))",
  )
  if (html) writeFileSync(join(cwd, 'index.html'), '<main>Prior version</main>')
  git('add', '.')
  git('commit', '-qm', 'base')
  const ticket: Ticket = {
    id: crypto.randomUUID(),
    base: git('rev-parse', 'HEAD'),
    phase: 'building',
    conversational: true,
    title: 'Fix the answer',
    claim: 'Return the correct number.',
    source: 'Team',
    sources: ['Team'],
    goal: 'Calculate correctly',
    principle: 'Keep it simple',
    verify: 'node --test',
    models: ['one', 'two', 'three', 'four'],
    crew: {
      quality: {
        role: 'Lead',
        id: 'qa',
        name: 'Pat',
        jobTitle: 'QA Manager',
        expertise: ['Testing'],
      },
      builders: [],
      reviewers: [],
    },
  }
  const state: ProductionState = {
    tickets: [ticket],
    revision: 0,
    skills: { 'design-principles': '', 'project-goals': '', 'empirical-research': '' },
    landing: createLanding(),
    history: [],
    trials: [],
  }
  const run: Execution = {
    cwd,
    binary: resolve('tests/fixtures/production-codex.cjs'),
    signal: new AbortController().signal,
    check() {},
    progress() {},
    inspect: async () => {
      throw Error('unexpected research')
    },
    compare: runCandidates,
  }
  if (html) {
    writeFileSync(join(cwd, 'index.html'), html)
    git('add', 'index.html')
    const seed = git('diff', '--cached', '--full-index', '--binary') + '\n'
    run.compare = (options) => runCandidates({ ...options, seed: options.seed ?? seed })
  }
  const build = () => execute(state, { kind: 'split', item: ticket }, run)
  return { ticket, state, build, run, cwd, git }
}

test('quality manager inspects only the winner after independent comparisons', async (t) => {
  const { ticket, state, build, cwd, git } = fixture(t)
  await build()
  assert.equal(ticket.phase, 'queued')
  assert.equal(ticket.acceptance?.candidate, ticket.result?.winner)
  assert.ok(
    ticket.worklog?.some(
      (r) =>
        r.kind === 'finding' &&
        r.name === 'Pat' &&
        r.text.startsWith('Both reviewers chose version ' + (ticket.result!.winner! + 1)),
    ),
  )
  assert.equal(ticket.acceptance?.ready, true)
  assert.equal(eligibleForApproval(state, ticket), true)
  prepareApproval(cwd, state, ticket)
  ticket.acceptance!.summary = 'Different explanation.'
  assert.throws(() => approve(cwd, state, ticket, ticket.approval!.commit), /does not match/)
  assert.equal(git('rev-parse', 'HEAD'), ticket.base)
  delete ticket.acceptance
  assert.equal(eligibleForApproval(state, ticket), false)
})

test('distinct tie keeps the blind verdict and requires two verified alternatives for manager selection', async (t) => {
  const { state, ticket, build } = fixture(t)
  // Both fixture reviewers choose A, with the anonymous order reversed.
  ticket.claim = 'Split QA fixture'
  await build()
  assert.equal(ticket.result?.verdict, 'tie')
  assert.equal(
    ticket.worklog?.some((r) => r.text.includes('Both reviewers chose')),
    false,
  )
  assert.notEqual(ticket.result!.alternatives![0], ticket.result!.alternatives![1])
  assert.equal(ticket.acceptance?.candidate, 1)
  assert.equal(state.landing.queue[0].patch, ticket.result?.alternatives?.[1])
  assert.equal(eligibleForApproval(state, ticket), true)
  ticket.acceptance!.candidate = 0
  assert.equal(eligibleForApproval(state, ticket), false)
  ticket.acceptance!.candidate = 1
  ticket.result!.evidence[0].exitCode = 1
  assert.equal(eligibleForApproval(state, ticket), false)
  ticket.result!.evidence[0].exitCode = 0
  ticket.result!.evidence = ticket.result!.evidence.filter((c) => c.candidate === 1)
  assert.equal(eligibleForApproval(state, ticket), false)
})

test('repeated negative QA stops without progress and remains retryable, malformed reports never queue', async (t) => {
  const { run, build, ticket, state } = fixture(t)
  let comparison: CandidateResult | undefined
  run.compare = async (options) => (comparison ??= await runCandidates(options))
  for (const [scenario, error] of [
    ['Missing QA inspection', /did not inspect/],
    ['Malformed QA fixture', /structured QA decision/],
    ['Invalid QA selection', /unavailable change/],
  ] as const) {
    ticket.claim = scenario
    await assert.rejects(build, error)
    assert.equal(state.landing.queue.length, 0)
  }
  ticket.claim = 'Reject QA fixture'
  await build()
  assert.equal(ticket.phase, 'failed')
  assert.equal(ticket.attempts?.length, 1)
  assert.equal(ticket.attempts?.[0].stage, 'Acceptance review')
  assert.equal(ticket.turn, undefined)
  assert.equal(ticket.error, 'The requested answer is missing.')
  assert.equal(state.landing.queue.length, 0)
})

test('checking a missing diff cannot erase a defect in the already inspected alternative', async (t) => {
  const { ticket, build, run, state } = fixture(t)
  ticket.claim = 'Split QA fixture · Incomplete negative QA'
  let comparison: CandidateResult | undefined
  run.compare = async (options) => (comparison ??= await runCandidates(options))
  await build()
  assert.equal(ticket.phase, 'failed')
  assert.equal(ticket.error, 'The requested answer is missing.')
  assert.equal(state.landing.queue.length, 0)
})
test('QA can clarify its own handoff and return a fenced decision without a rebuild', async (t) => {
  const { ticket, build, run } = fixture(t)
  ticket.claim = 'Recover QA format'
  let builds = 0
  run.compare = (options) => {
    builds++
    return runCandidates(options)
  }
  await build()
  assert.equal(builds, 1)
  assert.equal(ticket.phase, 'queued')
  assert.equal(ticket.worklog?.filter((row) => row.kind === 'retry').length, 2)
})
test('a QA decision must be plain, bounded, and cannot imply browser testing', () => {
  const valid = { ready: true, candidate: 1, summary: 'The correct answer is displayed.' }
  for (const invalid of [
    { cases: ['Still loses data.'] },
    { ready: false, cases: ['**Not valid**'] },
    { ready: false, cases: Array(12).fill('x'.repeat(300)) },
    { summary: '**Looks good**' },
    { summary: 'Verified in the browser.' },
    { summary: 'First. Second. Third.' },
    { note: 'extra' },
    { candidate: 2 },
    { ready: 'yes' },
  ])
    assert.equal(acceptanceReport.safeParse({ ...valid, ...invalid }).success, false)
})

for (const repair of [true, false])
  test(
    'a failed browser check gets a repair, then ' +
      (repair ? 'fresh QA and approval' : 'a retryable failure'),
    async (t) => {
      const html = '<button>Answer</button>'
      const { ticket, run, build, state } = fixture(t, html)
      let rounds = 0
      run.journey = async (item, candidate, document, _run, repeat, narrow) => {
        assert.equal(document, html)
        if (narrow) {
          assert.equal(repeat, undefined)
          assert.equal(rounds, 2)
          item.qaBrowser = { run: crypto.randomUUID(), candidate, narrow, actions: 3, live: false }
          return { verdict: 'passed', summary: 'The action also works on a narrow screen.' }
        }
        item.qaBrowser = { run: crypto.randomUUID(), candidate, actions: 2, live: false }
        rounds++
        return rounds === 2 && repair
          ? { verdict: 'passed', summary: 'Clicking the button shows the answer.' }
          : { verdict: 'failed', summary: 'Clicking answer did nothing.' }
      }
      const compare = run.compare
      const comparisons: string[] = []
      run.compare = async (options) => {
        if (comparisons.length) {
          assert.ok(options.seed)
          assert.ok(options.task.includes('Clicking answer did nothing.'))
        }
        comparisons.push(options.task)
        return compare(options)
      }
      await build()
      assert.equal(rounds, 2)
      assert.equal(comparisons.length, 2)
      assert.equal(ticket.phase, repair ? 'queued' : 'failed')
      assert.equal(ticket.attempts?.length, 1)
      assert.equal(state.landing.queue.length, repair ? 1 : 0)
      assert.equal(eligibleForApproval(state, ticket), repair)
      if (repair) {
        ticket.qaBrowser!.verdict = 'failed'
        assert.equal(eligibleForApproval(state, ticket), false)
      }
    },
  )

test('an inconclusive browser run leaves interactive work retryable, including after a repair', async (t) => {
  for (const repair of [true, false]) {
    const { ticket, run, build, state } = fixture(t, '<button>Answer</button>')
    let calls = 0
    run.journey = async (item, candidate) => {
      calls++
      if (calls === 1 && repair) {
        item.qaBrowser = { run: crypto.randomUUID(), candidate, live: false, actions: 2 }
        return { verdict: 'failed', summary: 'Click did nothing.' }
      }
      return { verdict: 'inconclusive', summary: 'QA could not open Chromium.' }
    }
    await build()
    assert.equal(ticket.phase, 'failed')
    assert.equal(calls, repair ? 2 : 1)
    assert.equal(state.landing.queue.length, 0)
    assert.equal(eligibleForApproval(state, ticket), false)
  }
})

test('excluding the QA manager still invokes acceptance and qualified browser testing', async (t) => {
  const { run, ticket, build, state } = fixture(t, '<button>Answer</button>')
  delete ticket.crew!.quality
  ticket.crew!.reviewers = [
    { role: 'Tester', id: 'browser', name: 'Dan', expertise: ['Playwright'] },
  ]
  run.journey = async (item, candidate, _html, _run, _repeat, narrow) => {
    item.qaBrowser = { run: crypto.randomUUID(), candidate, narrow, live: false, actions: 3 }
    return { verdict: 'passed', summary: 'The result appeared after a click.' }
  }
  await build()
  assert.equal(ticket.acceptance?.ready, true)
  assert.equal(ticket.qaBrowser?.verdict, 'passed')
  assert.equal(eligibleForApproval(state, ticket), true)
})

test('a blocked comparison on a small team keeps the same issue retryable without phantom actors', async (t) => {
  const { ticket, build, state, run, cwd } = fixture(t)
  ticket.crew!.builders = [{ id: 'first', name: 'Alex', role: 'Builder', expertise: [] }]
  ticket.boardIssue = 'ISS-1'
  state.skills = ticket.skills = {
    'design-principles': ticket.principle,
    'project-goals': ticket.goal,
    'empirical-research': 'Verify behavior on a clean copy.',
  }
  run.compare = async (options) => {
    options.onStage!('building', [0, 1])
    assert.deepEqual(ticket.turn?.agents, ['first'])
    options.onStage!('building', [1])
    assert.deepEqual(ticket.turn?.agents, [])
    options.onStage!('review', [0, 1])
    assert.deepEqual(ticket.turn?.agents, [])
    return {
      verdict: 'blocked',
      rounds: 2,
      patch: '',
      assessment: 'Failing suite',
      evidence: [],
      winner: null,
    }
  }
  await build()
  assert.equal(ticket.turn, undefined)
  assert.equal(ticket.phase, 'failed')
  assert.equal(reviewItems(state)[0]?.id, ticket.id)
  assert.equal(state.landing.queue.length, 0)
  const retry = dispatch(state, { type: 'retry', id: ticket.id }, cwd, () => ticket.base)
  assert.equal(retry?.kind, 'research')
  assert.equal(ticket.boardIssue, 'ISS-1')
  assert.equal(state.tickets.length, 1)
})

test('a product counterexample blocks even a positive manager assessment and both reviewers', async (t) => {
  const { ticket, state, build, run } = fixture(t)
  ticket.claim = 'Adversary found defect'
  const updates: string[] = []
  run.progress = (message) => updates.push(message)
  let n = 0
  const compare = run.compare
  run.compare = async (options) => {
    assert.equal(options.correctingReview, n > 0)
    if (n++) {
      assert.match(options.task, /requested answer is missing/)
      assert.deepEqual(options.earlierFindings, [])
    }
    return compare(options)
  }
  await build()
  assert.ok(updates.some((message) => message.startsWith('Correction 1 · Fixing review findings')))
  assert.ok(updates.some((message) => message.startsWith('Correction 1 · Independent review')))
  assert.equal(ticket.phase, 'failed')
  assert.equal(ticket.productReview?.verdict, 'failed')
  assert.equal(ticket.attempts?.[0].stage, 'Product review')
  const selected = ticket.attempts?.[0].candidate
  assert.ok(selected === 0 || selected === 1)
  const log = ticket.worklog!
  const handoff = log.findIndex((row) => row.kind === 'handoff' && row.to === 'Engineering')
  assert.ok(handoff > 0)
  assert.match(log[handoff - 1].text, /requested answer is missing/)
  assert.match(log[handoff].text, /regression test/)
  assert.doesNotMatch(log[handoff].text, /requested answer is missing/)
  assert.deepEqual(
    log
      .slice(handoff + 1)
      .filter((row) => row.kind === 'started' && row.text.startsWith('Rechecking'))
      .map((row) => row.text)
      .sort(),
    ['Rechecking the reported issue in version ' + (selected + 1) + '.'],
  )
  assert.equal(n, 2)
  assert.equal(state.landing.queue.length, 0)
})

test('narrow reviewer returns a failed journey to engineering, then must repeat it independently', async (t) => {
  const { ticket, state, build, run, cwd } = fixture(t, '<button>Reserve</button>')
  const reason = '"Reserve" double booked the last bike.'
  const calls: unknown[] = []
  run.journey = async (item, candidate, _html, _run, repeat, narrow = false) => {
    calls.push([narrow, repeat])
    item.qaBrowser = { run: crypto.randomUUID(), candidate, live: false, actions: 4, narrow }
    return calls.length === 2
      ? { verdict: 'failed', summary: reason }
      : { verdict: 'passed', summary: 'The second booking was refused.' }
  }
  await build()
  assert.deepEqual(calls, [
    [false, undefined],
    [true, undefined],
    [false, undefined],
    [true, reason],
  ])
  assert.equal(ticket.attempts?.[0].stage, 'Product review')
  assert.equal(ticket.phase, 'queued')
  const review = ticket.productReview!
  assert.equal(eligibleForApproval(state, ticket), true)
  delete ticket.productReview
  assert.equal(eligibleForApproval(state, ticket), false)
  assert.equal(
    reviewPhase({
      ...ticket,
      phase: 'building',
      qaBrowser: { ...ticket.qaBrowser!, narrow: false },
    }),
    'stale',
  )
  ticket.productReview = { ...review, run: review.desktop!.run }
  assert.equal(eligibleForApproval(state, ticket), false)
  ticket.productReview = review
  prepareApproval(cwd, state, ticket)
  review.desktop!.summary = 'Different evidence'
  assert.throws(() => approve(cwd, state, ticket, ticket.approval!.commit), /does not match/)
})

test('a phone reviewer requests a fresh check and stops on a repeated incomplete step', async (t) => {
  for (const completes of [false, true]) {
    const { run, ticket, build, state } = fixture(t, '<button>Reserve</button>')
    const visits: [number, string, boolean][] = []
    run.journey = async (item, candidate, html, _run, _repeat, narrow = false) => {
      visits.push([candidate, html, narrow])
      item.qaBrowser = { run: crypto.randomUUID(), candidate, narrow, live: false, actions: 3 }
      return !narrow || (completes && visits.length === 3)
        ? { verdict: 'passed', summary: 'Booking and cancellation both work.' }
        : { verdict: 'inconclusive', continue: true, summary: 'Cancellation was not exercised.' }
    }
    await build()
    assert.deepEqual(
      visits.map((v) => v[2]),
      [false, true, true],
    )
    assert.deepEqual(visits[1], visits[2])
    assert.equal(ticket.productReview?.prior?.summary, 'Cancellation was not exercised.')
    assert.equal(ticket.phase, completes ? 'queued' : 'failed')
    assert.equal(eligibleForApproval(state, ticket), completes)
    assert.equal(state.landing.queue.length, Number(completes))
    const review = ticket.productReview!
    review.prior!.run = review.run!
    assert.equal(reviewPhase(ticket), 'stale')
  }
})

test('full-stack sign-off requires successful reads and writes on both independent browsers', async (t) => {
  const { ticket, run, build, state } = fixture(t, '<button>Save</button>')
  run.journey = async (item, candidate, _html, _run, _repeat, narrow = false) => {
    item.qaBrowser = { run: crypto.randomUUID(), candidate, narrow, live: false, actions: 4 }
    return { verdict: 'passed', summary: 'Saved successfully.' }
  }
  await build()
  assert.equal(eligibleForApproval(state, ticket), true)
  ticket.localApiRequired = true
  assert.equal(eligibleForApproval(state, ticket), false)
  const review = ticket.productReview!
  review.desktop!.api = { reads: 1, writes: 1 }
  for (const bad of [0, -1, 1.5]) {
    ticket.qaBrowser!.api = { reads: 1, writes: bad }
    assert.equal(reviewPhase(ticket), 'stale')
  }
  ticket.qaBrowser!.api = { reads: 2, writes: 1 }
  assert.equal(reviewPhase(ticket), 'passed')
  ticket.restartRequired = true
  assert.equal(reviewPhase(ticket), 'stale')
  review.desktop!.api.restarted = true
  assert.equal(reviewPhase(ticket), 'passed')
  review.desktop!.api.reads = 0
  assert.equal(reviewPhase(ticket), 'stale')
  delete ticket.productReview
  delete ticket.productReviewRequired
  assert.equal(reviewPhase(ticket), 'stale')
})

test('unrelated patch changes cannot keep the same QA defect in a repair loop', async (t) => {
  const { ticket, state, build, run, cwd, git } = fixture(t, '<button>Save</button>')
  let builds = 0
  run.compare = (options) => {
    assert.ok(++builds <= 2)
    writeFileSync(join(cwd, 'notes.txt'), 'Attempt ' + builds + '\n')
    git('add', 'notes.txt')
    return runCandidates({
      ...options,
      seed: git('diff', '--cached', '--full-index', '--binary') + '\n',
    })
  }
  run.journey = async (item, candidate) => {
    item.qaBrowser = { run: crypto.randomUUID(), candidate, live: false, actions: 2 }
    return { verdict: 'failed', summary: '"Save" lost the record.' }
  }
  await build()
  assert.equal(builds, 2)
  assert.equal(ticket.phase, 'failed')
  assert.equal(state.landing.queue.length, 0)
})
test('rewording a failed interaction on unchanged code cannot drive endless revisions', async (t) => {
  const { ticket, state, build, run } = fixture(t, '<button>Save</button>')
  let calls = 0
  run.journey = async (item, candidate) => {
    item.qaBrowser = { run: crypto.randomUUID(), candidate, live: false, actions: 2 }
    assert.ok(++calls <= 2)
    return {
      verdict: 'failed',
      summary: calls === 1 ? '"Save" lost the record.' : '"Save" didn’t store the change.',
    }
  }
  await build()
  assert.equal(calls, 2)
  assert.equal(ticket.phase, 'failed')
  assert.equal(state.landing.queue.length, 0)
})
test('distinct browser findings can drive further repairs, preserving both gestures and the selected candidate', async (t) => {
  const { ticket, state, build, run } = fixture(t, '<button>Save</button><button>Undo</button>')
  const first = '"Save" did not persist the change.'
  const second = '"Undo" did not restore the original value.'
  const calls: (string | undefined)[] = []
  run.journey = async (item, candidate, _html, _run, repeat, narrow = false) => {
    item.qaBrowser = { run: crypto.randomUUID(), candidate, live: false, actions: 4, narrow }
    calls.push(repeat)
    if (calls.length === 1) return { verdict: 'failed', summary: first }
    if (calls.length === 3) return { verdict: 'failed', summary: second }
    return { verdict: 'passed', summary: 'The record changed and was restored.' }
  }
  await build()
  assert.equal(ticket.phase, 'queued')
  assert.deepEqual(calls, [undefined, first, undefined, first, second])
  assert.deepEqual(
    ticket.attempts?.map((a) => [a.browser, a.candidate]),
    [
      ['desktop', 1],
      ['narrow', 1],
    ],
  )
  assert.equal(eligibleForApproval(state, ticket), true)
})

test('a reviewer may keep exploring with new evidence and an explicit next step', async (t) => {
  const { ticket, build, run } = fixture(t, '<button>Finish</button>')
  let phone = 0
  run.journey = async (item, candidate, _html, _run, _repeat, narrow = false) => {
    if (narrow) phone++
    item.qaBrowser = {
      run: crypto.randomUUID(),
      candidate,
      live: false,
      actions: 3 + phone,
      narrow,
    }
    if (narrow && phone < 3)
      return {
        verdict: 'inconclusive',
        continue: true,
        summary:
          phone === 1
            ? 'Verify the confirmation state.'
            : 'Verify cancellation after confirmation.',
      }
    return { verdict: 'passed', summary: 'Cancellation restores the transaction.' }
  }
  await build()
  assert.equal(phone, 3)
  assert.equal(ticket.phase, 'queued')
  assert.equal(ticket.productReview?.prior?.summary, 'Verify cancellation after confirmation.')
})

test('Lead continues while the missing proof changes, stops on a blocker or repeated gap', async (t) => {
  const { run, ticket } = fixture(t)
  const log: string[] = []
  const inspect = (claim: string) =>
    lead(run.cwd, run.binary, { ...ticket, claim }, run.signal, (text) => log.push(text))
  const ready = await inspect('Lead progress fixture')
  assert.equal(ready.type, 'ready')
  assert.equal(log.length, 3)
  await assert.rejects(inspect('Lead blocker fixture'), /Missing required test data/)
  assert.equal(log.length, 4)
  await assert.rejects(inspect('Lead stall fixture'), /Progress stopped/)
  assert.equal(log.length, 6)
})

test('a specific QA blocker stops without starting another comparison', async (t) => {
  const { run, ticket, state, build } = fixture(t)
  ticket.claim = 'Blocked QA fixture'
  const compare = run.compare
  let calls = 0
  run.compare = (options) => {
    calls++
    return compare(options)
  }
  await build()
  assert.equal(ticket.phase, 'failed')
  assert.equal(ticket.error, 'The required input file is unavailable.')
  assert.equal(calls, 1)
  assert.equal(state.landing.queue.length, 0)
})

test('only a verified unanimous prototype supplies code and obligations, never approval', async (t) => {
  for (const scenario of ['verified', 'missing review', 'split vote', 'blocked']) {
    const { ticket, run, build, state } = fixture(t)
    const proof = {
      candidate: 0 as const,
      round: 1,
      output: '✔ draft (2ms)\nℹ pass 1',
      exitCode: 0,
    }
    ticket.research = {
      verdict: scenario === 'blocked' ? 'blocked' : 'winner',
      winner: 0,
      unanimous: scenario !== 'split vote',
      patch: 'prototype',
      rounds: 1,
      assessment: 'checked',
      evidence: [
        { ...proof, role: 'builder', model: 'one', command: 'node --test', replayed: ['draft'] },
        { ...proof, role: 'reviewer', model: 'three', command: 'cd A && node --test' },
        { ...proof, role: 'reviewer', model: 'four', command: 'cd B && node --test' },
      ],
    }
    if (scenario === 'missing review') ticket.research.evidence.pop()
    run.compare = async (options) => {
      assert.equal(options.seed, scenario === 'verified' ? 'prototype' : undefined)
      assert.deepEqual(options.requiredCases, scenario === 'verified' ? ['draft'] : [])
      assert.equal(options.drafts, undefined)
      throw Error('needs fresh verification')
    }
    await assert.rejects(build(), /needs fresh verification/)
    assert.equal(ticket.result, undefined)
    assert.equal(state.landing.queue.length, 0)
  }
})

test('a repeated defect gets a manager diagnosis before engineering and both QA checks run again', async (t) => {
  const { ticket, run, state, build } = fixture(t, '<button>Reserve</button>')
  ticket.crew!.lead = { id: 'lead', name: 'Kim', role: 'Lead', expertise: [] }
  const messages: string[] = []
  run.progress = (message) => messages.push(message)
  const reason = 'Reserve double booked the last bike.'
  const calls: unknown[] = []
  run.journey = async (item, candidate, _html, _run, repeat, narrow = false) => {
    calls.push([narrow, repeat])
    item.qaBrowser = { run: crypto.randomUUID(), candidate, live: false, actions: 4, narrow }
    return calls.length <= 2
      ? { verdict: 'failed', summary: reason }
      : { verdict: 'passed', summary: 'The second booking was refused.' }
  }
  await build()
  assert.equal(ticket.phase, 'queued', ticket.error)
  assert.equal(messages.filter((m) => m.includes('investigating why')).length, 1)
  assert.deepEqual(calls, [
    [false, undefined],
    [false, reason],
    [false, reason],
    [true, undefined],
  ])
  assert.equal(eligibleForApproval(state, ticket), true)
  assert.equal(ticket.approval, undefined)
})

test('a small model catalog still runs two independent reviewer sessions and rejects replaying one seat', async (t) => {
  const { ticket, build, state } = fixture(t)
  ticket.independentSessions = true
  ticket.models = ['one', 'one', 'one', 'one']
  await build()
  assert.equal(ticket.phase, 'queued', ticket.error)
  assert.equal(eligibleForApproval(state, ticket), true)
  const checks = ticket.result!.evidence.filter((c) => c.role === 'reviewer')
  assert.deepEqual([...new Set(checks.map((c) => c.reviewerSlot))].sort(), [2, 3])
  for (const check of checks) check.reviewerSlot = 2
  assert.equal(eligibleForApproval(state, ticket), false)
})

test('QA bundles related defects into one correction and revisits each before sign-off', async (t) => {
  const { run, ticket, build, state } = fixture(t)
  ticket.claim = 'Related cases fixture'
  const compare = run.compare
  const tasks: string[] = []
  run.compare = async (options) => {
    tasks.push(options.task)
    if (tasks.length > 2) throw Error('Repeated the comparison instead of revisiting the cases')
    return compare(options)
  }
  await build()
  assert.equal(tasks.length, 2)
  assert.equal(ticket.phase, 'queued')
  const checks = ticket.result!.evidence
  assert.equal(checks.length, 3)
  assert.equal(checks.filter((c) => c.role === 'builder').length, 1)
  assert.equal(new Set(checks.filter((c) => c.role === 'reviewer').map((c) => c.model)).size, 2)
  assert.ok(checks.every((c) => c.candidate === ticket.attempts?.[0].candidate))
  assert.equal(eligibleForApproval(state, ticket), true)
  const removed = checks.pop()!
  assert.equal(eligibleForApproval(state, ticket), false)
  checks.push(removed)
  assert.equal(ticket.attempts?.length, 1)
  assert.deepEqual(ticket.attempts[0].cases, [
    'Cancel loses the edited amount.',
    'Retry creates a duplicate invoice.',
  ])
  for (const message of [ticket.attempts[0].error, ...ticket.attempts[0].cases])
    assert.equal(tasks[1].split(message).length, 2)
  assert.equal(state.landing.queue.length, 1)
  assert.ok(
    ticket.worklog?.some((row) => row.kind === 'handoff' && row.text.includes('3 related cases')),
  )
})

test('a correction to version 1 stays with its original builder and requires both reviewers', async (t) => {
  const { ticket, state, build } = fixture(t)
  ticket.models = ['two', 'one', 'three', 'four']
  ticket.claim = 'Related cases fixture'
  await build()
  assert.equal(ticket.phase, 'queued')
  assert.equal(ticket.attempts?.[0].candidate, 0)
  assert.equal(ticket.result?.winner, 0)
  const evidence = ticket.result!.evidence
  assert.deepEqual(evidence.map((c) => c.model).sort(), ['four', 'three', 'two'])
  assert.ok(evidence.every((c) => c.candidate === 0))
  assert.equal(eligibleForApproval(state, ticket), true)
  for (const reviewer of evidence.filter((c) => c.role === 'reviewer')) {
    ticket.result!.evidence = evidence.filter((c) => c !== reviewer)
    assert.equal(eligibleForApproval(state, ticket), false)
  }
})

test('only builders and the QA manager receive project channel lookup during delivery', async (t) => {
  const { ticket, run, build } = fixture(t)
  ticket.claim = 'Channel boundary fixture'
  ticket.crew!.reviewers = [{ id: 'peer', name: 'Mei', role: 'Tester', expertise: [] }]
  run.channels = () => ({ channels: [] })
  await build()
  assert.equal(ticket.phase, 'queued')
  assert.equal(ticket.productReview?.verdict, 'passed')
})

test('a fresh split on the same ticket remembers QA without claiming an active correction', async (t) => {
  const { ticket, run, build } = fixture(t)
  ticket.attempts = [
    { stage: 'Product review', error: 'Keep edits when cancelling' },
    { stage: 'Browser QA', error: 'Duplicated after retry', cases: ['Lost after reload'] },
    { stage: 'split', error: 'private execution details' },
  ]
  run.compare = async (options) => {
    assert.deepEqual(options.earlierFindings, [
      'Duplicated after retry',
      'Lost after reload',
      'Keep edits when cancelling',
    ])
    assert.equal(options.correctingReview, false)
    assert.equal(options.repairTarget, undefined)
    assert.doesNotMatch(options.task, /Duplicated after retry|private execution details/)
    options.onStage!('building', [0, 1])
    assert.equal(ticket.turn?.correction, undefined)
    return {
      verdict: 'blocked',
      rounds: 1,
      patch: '',
      assessment: 'Stopped at comparison',
      evidence: [],
      winner: null,
    }
  }
  await build()
  assert.equal(ticket.phase, 'failed')
})

test('unfinished acceptance and product verification stay with QA on the same patch', async (t) => {
  const { ticket, run, build } = fixture(t)
  ticket.claim = 'Unfinished QA fixture'
  let builds = 0
  run.compare = (options) => {
    builds++
    return runCandidates(options)
  }
  await build()
  assert.equal(ticket.phase, 'queued')
  assert.equal(builds, 1)
  assert.equal(ticket.attempts?.length ?? 0, 0)
  assert.deepEqual(
    ticket.worklog?.filter((r) => r.kind === 'retry').map((r) => r.stage),
    ['QA', 'Product review'],
  )
  assert.equal(
    ticket.worklog?.some((r) => r.kind === 'handoff'),
    false,
  )
})
test('repeated unresolved QA cannot approve or dispatch a speculative patch', async (t) => {
  const { ticket, state, build } = fixture(t)
  ticket.claim = 'Unfinished QA fixture · Stuck QA fixture'
  await assert.rejects(build, /QA could not finish this check/)
  assert.equal(state.landing.queue.length, 0)
  assert.equal(ticket.attempts?.length ?? 0, 0)
})

test('a partial visual rejection must be clarified, never silently passed or sent to builders', async (t) => {
  const { ticket, state, run, build } = fixture(t)
  ticket.claim = 'Unfinished QA fixture · Ambiguous visual fixture'
  run.preview = () => {}
  let builds = 0
  run.compare = async (options) => {
    builds++
    const result = await runCandidates(options)
    const changes = testedChanges(ticket, result)
    assert.ok(changes.length && options.reviewRenders)
    for (const change of changes)
      options.reviewRenders.retain(
        result.rounds,
        change.candidate,
        change.patch,
        new Map([['/index.html', Buffer.from('<button>Verify</button>')]]),
      )
    return result
  }
  await assert.rejects(build, /Exercise the selected build/)
  assert.equal(builds, 1)
  assert.equal(state.landing.queue.length, 0)
  assert.equal(ticket.attempts?.length ?? 0, 0)
  const retries = ticket.worklog?.filter((r) => r.kind === 'retry').map((r) => r.text)
  assert.match(retries?.[0] ?? '', /separate what failed/)
  assert.match(retries?.[1] ?? '', /cross-desk recovery journeys still need verification/)
  ticket.claim += ' · Retract rejection fixture'
  await assert.rejects(build, /did not distinguish/)
  assert.equal(state.landing.queue.length, 0)
})

test('grouped review covers each gesture once per width and never accepts duplicate session proof', async (t) => {
  const { ticket, run } = fixture(t)
  const calls: string[] = []
  let reuse = false
  run.journey = async (item, candidate, _html, _run, repeat, narrow = false) => {
    calls.push([narrow, repeat].join('/'))
    item.qaBrowser = {
      candidate,
      narrow,
      run: reuse ? 'reused' : crypto.randomUUID(),
      live: false,
      actions: 3,
    }
    return { verdict: 'passed', summary: 'Verified' }
  }
  const cases = [
    { summary: 'Edit', narrow: false },
    { summary: 'Edit', narrow: true },
    { summary: 'Cancel', narrow: false },
    { summary: 'Edit', narrow: false },
  ]
  assert.equal((await reviewJourneys(ticket, 0, '', run, cases)).verdict, 'passed')
  assert.deepEqual(calls, ['false/Edit', 'false/Cancel', 'true/Edit'])
  reuse = true
  assert.equal((await reviewJourneys(ticket, 0, '', run, cases)).verdict, 'inconclusive')
  assert.equal(ticket.productReview, undefined)
})

test('QA owns an ambiguous rejection even without a missing browser width', async (t) => {
  const { ticket, run, build } = fixture(t)
  ticket.claim = 'Unfinished QA fixture · Ambiguous handoff fixture'
  let builds = 0
  run.compare = (options) => {
    builds++
    return runCandidates(options)
  }
  await build()
  assert.equal(ticket.phase, 'queued', ticket.error)
  assert.equal(builds, 1)
  assert.equal(ticket.attempts?.length ?? 0, 0)
  assert.deepEqual(
    ticket.worklog?.filter((r) => r.kind === 'retry').map((r) => r.stage),
    ['QA', 'QA', 'Product review', 'Product review'],
  )
})
test('a clarified reproducible defect cannot disappear as unfinished verification', async (t) => {
  const { ticket, build, state } = fixture(t)
  ticket.claim = 'Confirm defect fixture'
  await build()
  assert.equal(ticket.phase, 'failed')
  assert.equal(ticket.attempts?.[0].error, 'Discard stays active during a refresh.')
  assert.equal(state.landing.queue.length, 0)
})

test('successive QA checks retain the actual handoff in order without restarting a build', async (t) => {
  const { ticket, run, build } = fixture(t)
  ticket.claim = 'Sequential checks fixture'
  let builds = 0
  run.compare = (options) => {
    builds++
    return runCandidates(options)
  }
  await build()
  assert.equal(ticket.phase, 'queued')
  assert.equal(builds, 1)
  for (const stage of ['QA', 'Product review']) {
    const messages = ticket.worklog
      ?.filter((r) => r.kind === 'retry' && r.stage === stage)
      .map((r) => r.text)
    assert.deepEqual(messages, [
      'I checked mobile editing. Next I’ll check desktop keyboard focus.',
      'Desktop focus is correct. I still need to check recovery on another desk.',
    ])
  }
})
