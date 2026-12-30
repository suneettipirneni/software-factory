import { threadRecheck } from '../src/team/recheckState.ts'
import { automaticReview, freezeTeam } from '../shared/pipelines.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import { checkHistory } from '../src/team/checkAttempts.ts'
import { buildFeed } from '../src/team/feed.ts'

const feedback = 'Keep cents exact'
const ref = { goal: 'g', receipt: 'receipt', job: 'first', index: 0 }
function reviewer(id: number, job: string, cycle: number): Step {
  return {
    id,
    job,
    cycle,
    role: 'Reviewer',
    started: id,
    files: [],
    commands: [],
    prompt: '',
    failed: 0,
    outcome: 'completed',
    criteria: [{ state: 'pass', evidence: 'other criterion' }, { state: 'missing' }],
  }
}
function scenario(): Goal {
  const failed = reviewer(2, 'second', 2)
  failed.criteria![1] = { state: 'fail', evidence: 'Balance rounded down' }
  const passed = reviewer(3, 'third', 3)
  passed.criteria![1] = { state: 'pass', evidence: 'Price test returned one cent' }
  return {
    id: 'g',
    repo: 'a',
    title: 'Price',
    write: false,
    checks: ['Original'],
    instructions: 'Verify',
    status: 'review',
    note: '',
    budget: 3,
    cycle: 3,
    started: 1,
    next: 'Reviewer',
    feedback: [feedback],
    guides: [{ ...ref, thread: 'goal', required: true, created: 1 }],
    steps: [reviewer(1, 'first', 1), failed, passed],
  }
}
const task: Task = {
  repo: 'a',
  title: 'Review',
  branch: 'main',
  stage: 'Review',
  source: 'Codex',
  agent: 'Codex',
  seconds: 1,
  job: 'third',
  id: 3,
  goal: 'g',
  goalRole: 'Reviewer',
  goalCycle: 3,
  entries: [],
}
test('check history separates late, failed, and verified evidence without copying it to Team', () => {
  const goal = scenario()
  const post = buildFeed('a', [], [], [goal]).find((p) => p.guidance)!
  assert.equal(post.guidance?.check, 'Passed')
  assert.deepEqual(post.guidance?.reference, ref)
  assert.doesNotMatch(JSON.stringify(post), /rounded down|one cent|other criterion/)
  const attempts = checkHistory([goal], 'a', ref, feedback, [task])
  assert.deepEqual(
    attempts.map((a) => a.result),
    [
      { state: 'pass', evidence: 'Price test returned one cent' },
      { state: 'fail', evidence: 'Balance rounded down' },
      { state: 'late' },
    ],
  )
  assert.equal(attempts[0].transcript, task)
  assert.equal(attempts[1].transcript, undefined)
  goal.guides![0].revision = true
  delete goal.guides![0].required
  assert.deepEqual(
    checkHistory([goal], 'a', ref, feedback, []).map((r) => r.cycle),
    [3, 2],
  )
})
test('review links require one exact Reviewer identity and never borrow a session', () => {
  const goal = scenario()
  for (const mismatch of [
    { side: true },
    { id: 7 },
    { repo: 'other' },
    { goal: 'b' },
    { job: 'else' },
    { goalCycle: 1 },
    { goalRole: 'Builder' as const },
    { source: 'Local' as const },
  ]) {
    const wrong = { ...task, ...mismatch }
    for (const rows of [[wrong], [task, wrong]]) {
      assert.equal(checkHistory([goal], 'a', ref, feedback, rows)[0].transcript, undefined)
    }
  }
})
test('stale receipts, conflicting checks and malformed Reviewer reports cannot expose evidence', () => {
  const goal = scenario()
  assert.deepEqual(checkHistory([goal], 'other', ref, feedback, [task]), [])
  assert.deepEqual(checkHistory([goal, goal], 'a', ref, feedback, [task]), [])
  assert.deepEqual(checkHistory([goal], 'a', ref, 'changed', [task]), [])
  for (const change of [
    { index: 1 },
    { job: 'second' },
    { receipt: 'replaced' },
    { goal: 'elsewhere' },
  ])
    assert.deepEqual(checkHistory([goal], 'a', { ...ref, ...change }, feedback, [task]), [])
  goal.steps[2].criteria!.push({ state: 'missing' })
  assert.deepEqual(
    checkHistory([goal], 'a', ref, feedback, [task]).map((a) => a.cycle),
    [2, 1],
  )
  assert.notEqual(buildFeed('a', [], [], [goal]).find((p) => p.guidance)?.guidance?.check, 'Passed')
  goal.guides!.push({ ...goal.guides![0] })
  assert.deepEqual(checkHistory([goal], 'a', ref, feedback, [task]), [])
})

test('validated Reviewer summaries keep conversational notes and never strip ordinary chat', () => {
  const goal = scenario()
  const text =
    'Check the cart before merging.\nCHECK 1 PASS other criterion\nCHECK 2 PASS Price test returned one cent\nVERDICT: PASS'
  goal.steps[2].summary = text
  const final: Task = { ...task, entries: [{ kind: 'assistant', text }] }
  const session = (work: Task) => buildFeed('a', [], [work], [goal]).find((row) => row.work)!
  const rendered = session(final)
  assert.match(rendered.body, /Check the cart before merging/)
  assert.doesNotMatch(rendered.body, /CHECK 1|VERDICT:/)
  assert.deepEqual(rendered.reviewSummary, { goal: 'g', label: 'Cycle 3 · 2/2 checks passed' })
  assert.equal(final.entries[0].text, text)
  // An assistant entry may already be complete while the reviewer job is live.
  // The raw verdict belongs in the transcript until the turn finishes.
  const active = session({ ...final, following: true })
  assert.equal(active.reviewSummary, undefined)
  assert.equal(active.body, final.title)
  for (const override of [
    { goalCycle: 2 },
    { goalRole: 'Builder' as const },
    { entries: [{ kind: 'assistant' as const, text: 'VERDICT: PASS' }] },
  ]) {
    const other = session({ ...final, ...override })
    assert.equal(other.reviewSummary, undefined)
    assert.match(other.body, /VERDICT: PASS/)
  }
})

test('only the current untouched Team decision offers a checkout recheck', () => {
  const goal = scenario()
  goal.factoryFlow = 'automatic-v1'
  goal.pipeline = freezeTeam(automaticReview, [])
  goal.outputGuard = { phase: 'held', reason: 'checkout-changed' }
  goal.testGuard = { phase: 'verified', files: [] }
  const current: Task = {
    ...task,
    base: 1,
    outcome: 'completed',
    acceptance: ['Original', 'Team check 1 · ' + feedback].map((text) => ({ text, done: false })),
  }
  assert.equal(threadRecheck(goal, 'third', [current], true)?.phase, 'offer')
  assert.equal(threadRecheck(goal, 'third', [current], false), undefined)
  for (const rows of [
    [current, current],
    [{ ...current, repo: 'b' }],
    [{ ...current, feedback: 'hold' }],
    [{ ...current, job: 'second' }],
  ])
    assert.equal(threadRecheck(goal, 'third', rows, true), undefined)
})

test('thread rechecks follow the original job through pauses and only link an unambiguous final decision', () => {
  const goal = scenario()
  goal.verificationRetry = { cycle: 3, job: 'third' }
  const state = (rows: Task[] = [task]) => threadRecheck(goal, 'third', rows, false)
  goal.status = 'running'
  assert.equal(state()?.phase, 'active')
  goal.status = 'paused'
  assert.equal(state()?.note, 'Paused')
  goal.status = 'stopped'
  assert.equal(state()?.note, 'Stopped')
  goal.status = 'review'
  assert.equal(state(), undefined)
  goal.steps.push(reviewer(4, 'fourth', 3))
  const final: Task = { ...task, id: 4, job: 'fourth', outcome: 'completed', decision: 'Approved' }
  for (const rows of [
    [task],
    [task, final, final],
    [task, { ...final, goal: 'foreign' }],
    [task, { ...final, following: true }],
  ]) {
    assert.equal(state(rows)?.phase, 'syncing')
  }
  assert.equal(state([task, final])?.note, 'Approved locally')
  assert.equal(state([task, { ...final, decision: undefined }])?.note, 'Review ready')
  assert.equal(threadRecheck(goal, 'fourth', [task, final], true), undefined)
  goal.verificationRetry.cycle = 2
  assert.equal(state([task, final]), undefined)
})
