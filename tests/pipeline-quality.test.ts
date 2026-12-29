import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance, briefing, results } from '../server/codex/loop.ts'
import { sessionParams } from '../server/codex/protocol.ts'
import { goalInput, goalPhase, goalTransition, type Goal, type Step } from '../shared/loops.ts'
import { freezeTeam, standard, snapshot, agentInstructionLimit } from '../shared/pipelines.ts'

function reviewer(testers = 2): Goal {
  const pipeline = freezeTeam(standard, [])
  const [, , test, review] = pipeline.steps
  pipeline.steps = [...Array.from({ length: testers }, () => ({ ...test })), review]
  return {
    pipeline,
    id: 'goal',
    started: 0,
    title: 'Ship',
    instructions: 'Verify',
    checks: ['Runs'],
    write: false,
    budget: 1,
    repo: 'local',
    cycle: 1,
    slot: testers,
    next: 'Reviewer',
    status: 'running',
    note: '',
    feedback: [],
    steps: [],
  }
}
function attempt(slot: number, attempt: Partial<Step> = {}): Step {
  return {
    role: 'Tester',
    id: slot + 100,
    slot,
    job: 'job-' + slot,
    cycle: 1,
    started: 0,
    commands: ['pnpm test'],
    failed: 0,
    summary: 'Passed',
    files: [],
    prompt: 'Verify',
    outcome: 'completed',
    ...attempt,
  }
}
const verdict = attempt(2, { role: 'Reviewer', summary: 'VERDICT: PASS' })
const pendingReview = { ...verdict, outcome: undefined, summary: undefined }

test('maximum-size goals retain agent guards, criteria and fresh evidence within Codex limits', () => {
  const g = reviewer(9)
  const guard = 'Always check keyboard navigation.'
  const body = 'A'.repeat(agentInstructionLimit - guard.length) + guard
  const assignment = g.pipeline!.steps.at(-1)!
  assignment.name = 'r'.repeat(62)
  assignment.body = body
  assignment.brief = 'b'.repeat(1200)
  g.pipeline!.name = 'p'.repeat(62)
  const input = goalInput.parse({
    title: 't'.repeat(120),
    repo: g.repo,
    write: g.write,
    instructions: 'i'.repeat(16000),
    checks: Array.from({ length: 12 }, (_, i) => String(i).padStart(500, 'c')),
    budget: 1,
    pipeline: g.pipeline,
  })
  const feedback = Array.from({ length: 3 }, (_, i) => String(i).padStart(4000, 'f'))
  const steps = Array.from({ length: 9 }, (_, i) =>
    attempt(i, {
      agent: 'tester'.repeat(10),
      summary: 's'.repeat(6980) + 'Summary ' + i,
      commands: Array(3).fill('x'.repeat(300)),
      evidence: ['e'.repeat(1900) + 'Evidence ' + i],
      files: ['file'.repeat(90)],
    }),
  )
  const prompt = briefing({ ...g, ...input, feedback, steps })
  assert.ok(prompt.length <= 65000)
  assert.doesNotThrow(() => sessionParams('.', { prompt, access: 'read-only', effort: 'medium' }))
  for (const text of [input.instructions, ...input.checks, body, assignment.brief, ...feedback])
    assert.ok(prompt.includes(text))
  for (let i = 0; i < 9; i++) assert.ok(prompt.includes('Evidence ' + i))
  assert.ok(prompt.includes('Summary 8'))
  assert.ok(!prompt.includes('Summary 0'))
  const resumed = [...feedback, 'resume'.padEnd(4000, '!')]
  const afterResume = briefing({ ...g, ...input, feedback: resumed, steps })
  assert.ok(afterResume.length <= 65000)
  for (const text of [...resumed, body, ...input.checks]) assert.ok(afterResume.includes(text))
  for (let i = 0; i < 9; i++) assert.ok(afterResume.includes('Evidence ' + i))
  assignment.body += '!'
  assert.equal(snapshot.safeParse(g.pipeline).success, false)
})

test('failed retries cannot satisfy another Tester slot or poison a successful retry', () => {
  const failed = attempt(0, { failed: 1, outcome: 'failed', summary: 'Partial' })
  const missing = reviewer()
  missing.steps = [attempt(0), attempt(0), pendingReview]
  advance(missing, verdict)
  assert.equal(missing.status, 'exhausted')
  const retried = reviewer()
  retried.steps = [failed, attempt(0), attempt(1), pendingReview]
  advance(retried, verdict)
  assert.equal(retried.status, 'review')
})
test('every assigned Tester needs a completed attempt with fresh, successful checks', () => {
  for (const override of [
    { cycle: 0 },
    { failed: 1 },
    { summary: ' ' },
    { commands: [] },
    { outcome: 'interrupted' },
  ]) {
    const goal = reviewer()
    goal.steps = [attempt(0), attempt(1, override), pendingReview]
    advance(goal, verdict)
    assert.equal(goal.status, 'exhausted')
  }
})

test('missing completion or ambiguous final wording never earns a pass', () => {
  for (const altered of [
    { outcome: undefined },
    { outcome: 'failed' },
    { summary: 'VERDICT: PASS\nAdditional notes' },
    { summary: 'Not verified\rVERDICT: PASS' },
    { summary: 'VERDICT: REVISE\nVERDICT: PASS' },
  ]) {
    const goal = reviewer()
    const review = { ...verdict, ...altered }
    goal.steps = [attempt(0), attempt(1), pendingReview]
    advance(goal, review)
    assert.equal(goal.status, 'exhausted')
  }
  const missing = reviewer()
  missing.steps = [attempt(0), attempt(1, { outcome: undefined }), pendingReview]
  advance(missing, verdict)
  assert.equal(missing.status, 'exhausted')
})

test('a successful command cannot mask malformed or failed tool evidence', () => {
  const good = { type: 'command_execution', command: 'pnpm test', exit_code: 0 }
  for (const bad of [
    { ...good, command: ' ' },
    { ...good, command: undefined },
    { ...good, exit_code: undefined },
    { ...good, status: 'failed' },
    { type: 'mcp_tool_call', status: 'failed' },
  ]) {
    const goal = reviewer()
    const tester = attempt(1, { commands: [] })
    const events = [good, bad].map((item) => JSON.stringify({ type: 'item.completed', item }))
    results({ outcome: 'completed', events }, tester)
    assert.equal(tester.failed, 1)
    goal.steps = [attempt(0), tester, pendingReview]
    advance(goal, verdict)
    assert.equal(goal.status, 'exhausted')
  }
})

test('pending pauses, recoveries and terminal goals have explicit legal transitions', () => {
  const g = reviewer()
  assert.equal(goalPhase(g), 'ready')
  assert.equal(goalTransition(g, 'dispatch'), 'running')
  assert.equal(goalTransition(g, 'guide'), undefined)
  g.steps.push(pendingReview)
  assert.equal(goalPhase(g), 'working')
  assert.equal(goalTransition(g, 'dispatch'), undefined)
  assert.equal(goalTransition(g, 'pause'), 'paused')
  g.status = 'paused'
  assert.equal(goalPhase(g), 'pausing')
  assert.equal(goalTransition(g, 'advance'), 'paused')
  assert.equal(goalTransition(g, 'resume'), undefined)
  g.status = 'blocked'
  assert.equal(goalPhase(g), 'recovering')
  assert.equal(goalTransition(g, 'advance'), 'blocked')
  assert.equal(goalTransition(g, 'resume'), undefined)
  g.steps = [verdict]
  assert.equal(goalPhase(g), 'blocked')
  assert.equal(goalTransition(g, 'resume'), 'running')
  g.status = 'paused'
  assert.equal(goalPhase(g), 'paused')
  assert.equal(goalTransition(g, 'resume'), 'running')
  assert.equal(goalTransition(g, 'restart'), undefined)

  for (const status of ['review', 'exhausted', 'stopped'] as const) {
    g.status = status
    for (const event of [
      'dispatch',
      'resume',
      'pause',
      'stop',
      'guide',
      'failure',
      'advance',
      'restart',
      'verified',
      'exhausted',
    ] as const)
      assert.equal(goalTransition(g, event), undefined)
  }
})

test('stale job, slot, role and cycle completions cannot resolve a later turn', () => {
  const g = reviewer()
  g.steps = [attempt(0), attempt(1), pendingReview]
  const before = structuredClone(g)
  for (const stale of [
    { job: 'previous' },
    { slot: 1 },
    { role: 'Tester' as const },
    { cycle: 0 },
  ]) {
    advance(g, { ...verdict, ...stale })
    assert.deepEqual(g, before)
  }
  advance(g, verdict)
  assert.equal(g.status, 'review')
  advance(g, { ...verdict, summary: 'VERDICT: REVISE' })
  assert.equal(g.status, 'review')
})

test('a Tester completion consumes its reservation exactly once', () => {
  const g = reviewer()
  g.next = 'Tester'
  g.slot = 0
  const first = attempt(0)
  g.steps = [{ ...first, outcome: undefined, summary: undefined }]
  assert.equal(goalTransition(g, 'verified'), undefined)
  assert.equal(goalTransition(g, 'exhausted'), undefined)
  assert.equal(advance(g, first), true)
  assert.equal(goalPhase(g), 'ready')
  assert.equal(advance(g, first), false)
  assert.equal(g.slot, 1)
  assert.equal(g.next, 'Tester')
  assert.deepEqual(g.steps, [first])
})
