import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import { recheckFor, reviewTrail } from '../src/team/criterionHistory.ts'
import { recheckBrief } from '../server/codex/rechecks.ts'

function turn(role: Step['role'], cycle: number, id: number): Step {
  return {
    role,
    cycle,
    id,
    job: 'turn-' + id,
    started: id,
    commands: [],
    failed: 0,
    files: [],
    prompt: '',
    outcome: 'completed',
  }
}
function scenario(): Goal {
  const reviewer = turn('Reviewer', 1, 1)
  reviewer.criteria = [
    { state: 'pass', evidence: 'original' },
    { state: 'fail', evidence: 'Missing boundary' },
    { state: 'missing' },
  ]
  return {
    id: 'ledger',
    repo: 'cart',
    title: 'Price',
    checks: ['Exact', 'Empty', 'Limit'],
    cycle: 2,
    started: 1,
    instructions: 'test',
    budget: 3,
    write: false,
    next: 'Builder',
    feedback: [],
    note: '',
    status: 'running',
    steps: [reviewer],
  }
}
function brief(goal: Goal) {
  const { text, receipt } = recheckBrief(goal, 6000)
  const step = turn('Builder', 2, 2)
  step.recheck = receipt
  step.prompt = text + '\n\nRole'
  goal.steps.push(step)
  return step
}
test('brief receipts cover complete evidence lines and never truncate a suite invocation', () => {
  const g = scenario()
  const { text, receipt } = recheckBrief(g, 6000)
  assert.deepEqual(receipt?.numbers, [2, 3])
  const first = text.indexOf('\nCriterion 3')
  const partial = recheckBrief(g, first + 4)
  assert.equal(partial.text, text.slice(0, first))
  assert.deepEqual(partial.receipt?.numbers, [2])
  assert.deepEqual(recheckBrief(g, first - 1).text, '')
  const tester = turn('Tester', 1, 5)
  tester.suites = [
    { state: 'failed', command: 'pnpm test -- ' + 'x'.repeat(6000) },
    { state: 'failed', command: 'node --test' },
  ]
  g.steps.unshift(tester)
  const retry = recheckBrief(g, 6000)
  assert.match(retry.text, /node --test/)
  assert.doesNotMatch(retry.text, /pnpm/)
})
test('history retains failure, missing, resolution and regression as the Reviewer advances', () => {
  const g = scenario()
  assert.deepEqual(
    reviewTrail(g, []).map((t) => t.phase),
    ['pending', 'pending'],
  )
  brief(g)
  const next = turn('Reviewer', 2, 3)
  next.criteria = [
    { state: 'fail', evidence: 'new issue' },
    { state: 'pass', evidence: 'empty now supported' },
    { state: 'missing' },
  ]
  g.steps.push(next)
  const rows = reviewTrail(g, [])
  assert.deepEqual(
    rows.map((t) => t.phase),
    ['regressed', 'fixed', 'missing'],
  )
  assert.equal(rows[1].reviews[0].briefs[0].name, 'Builder')
  assert.equal(rows[1].reviews[1].result.state, 'pass')
  g.cycle = 3
  assert.ok(reviewTrail(g, []).every((t) => t.phase === 'pending'))
  g.steps.push({ ...next, id: 6, job: 'wrong', cycle: 3, criteria: [{ state: 'missing' }] })
  assert.deepEqual(reviewTrail(g, []), [])
})
test('only attached complete receipts and unique local task bindings expose transcript links', () => {
  const g = scenario()
  const step = brief(g)
  const task = {
    job: step.job,
    id: step.id,
    goal: g.id,
    repo: g.repo,
    source: 'Codex',
    goalRole: 'Builder',
    goalCycle: 2,
    entries: [{ kind: 'user', text: step.prompt }],
  } as Task
  const briefs = (tasks: Task[]) => reviewTrail(g, tasks)[0].reviews[0].briefs
  assert.equal(briefs([task])[0].task, task)
  assert.deepEqual(
    recheckFor(task, [g], [task])?.gaps.map((gap) => gap.number),
    [2, 3],
  )
  const edited = { ...task, entries: [{ kind: 'user' as const, text: 'unrelated' }] }
  assert.equal(recheckFor(edited, [g], [edited]), undefined)
  assert.equal(recheckFor(task, [g], [edited]), undefined)
  for (const rows of [
    [edited],
    [task, task],
    [{ ...task, repo: 'other' }],
    [{ ...task, goalCycle: 1 }],
    [{ ...task, side: true }],
  ]) {
    assert.equal(briefs(rows)[0].task, undefined)
  }
  const record = step.recheck!
  for (const receipt of [
    undefined,
    { ...record, reviewJob: 'foreign' },
    { ...record, offset: 0 },
    { ...record, numbers: [3, 2] },
  ]) {
    step.recheck = receipt
    assert.deepEqual(briefs([task]), [])
  }
  step.recheck = record
  step.prompt = step.prompt.replace('Missing boundary', 'Unknown boundary')
  assert.deepEqual(briefs([task]), [])
})
test('a criterion added mid-review is late, not a prior failure', () => {
  const g = scenario()
  g.cycle = 1
  g.guides = [
    { index: 0, required: true, job: g.steps[0].job, thread: 'goal', created: 2, receipt: 'r' },
  ]
  g.feedback = ['Cents exact']
  g.steps[0].criteria!.push({ state: 'missing' })
  assert.equal(reviewTrail(g, []).at(-1)?.phase, 'late')
  g.steps.push({ ...g.steps[0] })
  assert.deepEqual(reviewTrail(g, []), [])
})

test('a pinned recheck supersedes earlier evidence until the new Reviewer finishes', () => {
  const goal = scenario()
  brief(goal)
  const prior = turn('Reviewer', 2, 3)
  prior.criteria = goal.checks.map(() => ({ state: 'pass', evidence: 'First verification' }))
  goal.steps.push(prior)
  goal.verificationRetry = { cycle: 2, job: prior.job }
  goal.steps.push(turn('Tester', 2, 4))
  const pending = reviewTrail(goal, [])
  assert.equal(pending[0].phase, 'pending')
  assert.equal(pending[0].reviews.at(-1)?.attempt, 'superseded')
  const fresh = turn('Reviewer', 2, 5)
  fresh.criteria = goal.checks.map(() => ({ state: 'pass', evidence: 'New verification' }))
  goal.steps.push(fresh)
  const result = reviewTrail(goal, [])
  assert.equal(result[0].phase, 'fixed')
  assert.deepEqual(
    result[0].reviews.map((r) => r.attempt),
    ['ordinary', 'superseded', 'recheck'],
  )
  goal.verificationRetry = { cycle: 1, job: prior.job }
  assert.deepEqual(reviewTrail(goal, []), [])
  goal.verificationRetry = { cycle: 2, job: 'foreign' }
  assert.deepEqual(reviewTrail(goal, []), [])
  goal.verificationRetry = { cycle: 2, job: prior.job }
  goal.steps.push({ ...fresh, id: 6, job: 'extra' })
  assert.deepEqual(reviewTrail(goal, []), [])
})

test('a held checkout cannot resolve a previous failure in Team', () => {
  const goal = scenario()
  goal.status = 'review'
  goal.outputGuard = { phase: 'held', reason: 'checkout-changed' }
  const prior = turn('Reviewer', 2, 3)
  prior.criteria = goal.checks.map(() => ({ state: 'pass', evidence: 'First verification' }))
  goal.steps.push(prior)
  const result = reviewTrail(goal, [])
  assert.equal(result[0].phase, 'pending')
  assert.equal(result[0].reviews.at(-1)?.attempt, 'held')
})
