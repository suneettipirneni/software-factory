import { execFileSync } from 'node:child_process'
import { results } from '../server/codex/loop.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { suiteRetries } from '../shared/rechecks.ts'
import { verificationProblem } from '../server/codex/verification.ts'
import { supportsFactoryFlow } from '../shared/factoryFlow.ts'
import type { Goal, Step } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

function pipeline(order = 'LBTR') {
  const team = freezeTeam(standard, [])
  team.steps = Array.from(order, (role) => ({ ...team.steps['LBTR'.indexOf(role)] }))
  return team
}

test('default, standard and repeated slots within a role are eligible', () => {
  assert.ok(supportsFactoryFlow(undefined))
  for (const order of ['LBTR', 'LBBTR', 'LBTTR', 'LBBTTR'])
    assert.ok(supportsFactoryFlow(pipeline(order)), order)
})

for (const order of ['', 'BTR', 'LTR', 'LBR', 'LBT', 'LLBTR', 'LBTBTR', 'LBTRR', 'LBTRT'])
  test('reject invalid stage order ' + JSON.stringify(order), () => {
    assert.equal(supportsFactoryFlow(pipeline(order)), false)
  })

test('templates and shared identities across any pair of roles are ineligible', () => {
  assert.equal(supportsFactoryFlow({ ...pipeline(), flow: { kind: 'tdd' } }), false)
  const staged = pipeline()
  staged.steps[1].stage = 'Red'
  assert.equal(supportsFactoryFlow(staged), false)
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++) {
      const team = pipeline()
      team.steps[j].agent = team.steps[i].agent
      assert.equal(supportsFactoryFlow(team), false)
    }
})

function fixture(order = 'LBTR') {
  const team = pipeline(order)
  const steps = team.steps.map(({ role }, slot): Step => ({
    role,
    slot,
    id: slot + 1,
    job: 'job-' + slot,
    cycle: 1,
    started: 1,
    prompt: '',
    commands: ['node --test'],
    files: [],
    failed: 0,
    outcome: 'completed',
    summary: 'Ran tests',
    verification: { state: 'checked', reason: '' },
  }))
  const reviewer: Step = {
    ...steps.pop()!,
    summary: 'CHECK 1 PASS clamps\nCHECK 2 PASS preserves\nVERDICT: PASS',
    criteria: [
      { state: 'pass', evidence: 'clamps' },
      { state: 'pass', evidence: 'preserves' },
    ],
  }
  const g: Goal = {
    factoryFlow: 'intent-v1',
    pipeline: team,
    id: 'price',
    repo: 'shop',
    title: 'Price',
    cycle: 1,
    steps,
    feedback: [],
    checks: ['Clamp negatives', 'Preserve positives'],
    instructions: 'Check price',
    next: 'Reviewer',
    budget: 3,
    started: 1,
    write: false,
    status: 'running',
    note: '',
  }
  return { g, reviewer }
}

test('accept independent checks with a pending Reviewer reservation and distinct retries', () => {
  const { g, reviewer } = fixture('LBBTTR')
  g.steps.unshift({ ...g.steps[3], job: 'retry-source', failed: 1 })
  g.steps.push({ ...reviewer, outcome: undefined, summary: undefined, verification: undefined })
  assert.equal(verificationProblem(g, reviewer), undefined)
  g.steps[4].job = g.steps[5].job
  assert.match(verificationProblem(g, reviewer)!, /reused/)
})

test('default pipeline accepts current proof, rejects earlier cycle Reviewer', () => {
  const { g, reviewer } = fixture()
  delete g.pipeline
  assert.equal(verificationProblem(g, reviewer), undefined)
  assert.match(verificationProblem(g, { ...reviewer, cycle: 0 })!, /this cycle/)
})

for (const role of ['Tester', 'Reviewer']) {
  for (const source of [
    'empty',
    'blank',
    'absent',
    'Lead',
    'Builder',
    'prior cycle',
    'retry',
    'other verifier',
  ])
    test(role + ' rejects job from ' + source, () => {
      const { g, reviewer } = fixture()
      const tester = g.steps[2]
      const step = role === 'Tester' ? tester : reviewer
      switch (source) {
        case 'empty':
          step.job = ''
          break
        case 'blank':
          step.job = '   '
          break
        case 'absent':
          Reflect.deleteProperty(step, 'job')
          break
        case 'Lead':
          step.job = g.steps[0].job
          break
        case 'Builder':
          step.job = g.steps[1].job
          break
        case 'prior cycle':
          g.steps.unshift({ ...step, cycle: 0 })
          break
        case 'retry':
          g.steps.unshift({ ...step, id: 55 })
          break
        case 'other verifier':
          step.job = step === tester ? reviewer.job : tester.job
          break
      }
      assert.match(verificationProblem(g, reviewer)!, /missing job|reused/)
    })
}

for (const state of [undefined, 'missing', 'failed', 'incomplete'] as const)
  test('Reviewer requires checked journal despite command and PASS, state ' + state, () => {
    const { g, reviewer } = fixture()
    reviewer.verification = state && { state, reason: 'No check' }
    assert.match(verificationProblem(g, reviewer)!, /Reviewer/)
  })

test('each acceptance check requires a passing row with evidence', () => {
  const { g, reviewer } = fixture()
  const pass = reviewer.criteria![0]
  const cases: Step['criteria'][] = [
    undefined,
    [],
    [pass],
    [pass, pass, pass],
    [pass, { state: 'missing' }],
    [pass, { state: 'fail', evidence: 'wrong amount' }],
    [pass, { state: 'pass', evidence: ' ' }],
  ]
  for (const criteria of cases)
    assert.match(
      verificationProblem(g, { ...reviewer, criteria })!,
      /Incomplete acceptance evidence|Criterion 2/,
    )
})

test('named failed cases still require a matching Tester pass', () => {
  const { g, reviewer } = fixture()
  const command = 'node --test'
  g.steps[1].suites = [{ command, state: 'failed', excerpt: 'failed', cases: ['clamp'] }]
  g.steps[2].suites = [{ command, state: 'passed', excerpt: 'passed', cases: ['renamed'] }]
  assert.match(verificationProblem(g, reviewer)!, /Missing named pass/)
  g.steps[2].suites[0].cases = ['clamp']
  assert.equal(verificationProblem(g, reviewer), undefined)
})

test('legacy checkpoints retain the command fallback and verdict-only review', () => {
  const { g, reviewer } = fixture()
  delete g.factoryFlow
  delete g.steps[2].verification
  delete reviewer.criteria
  delete reviewer.verification
  reviewer.summary = 'VERDICT: PASS'
  reviewer.commands = []
  assert.equal(verificationProblem(g, reviewer), undefined)
  reviewer.summary = 'VERDICT: REVISE'
  assert.match(verificationProblem(g, reviewer)!, /requested changes/)
})

test('a real zero-exit skipped suite vetoes Reviewer signoff until fresh evidence arrives', () => {
  const { g, reviewer } = fixture()
  function run(id: string, skip: boolean) {
    const script =
      'require("node:test")' +
      (skip ? '.skip' : '') +
      '("ledger",()=>require("node:assert/strict").equal(2+2,4))'
    const aggregated_output = execFileSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, NO_COLOR: '1' },
    })
    assert.match(aggregated_output, skip ? /pass 0/ : /pass 1/)
    return {
      type: 'command_execution',
      id,
      command: "node -e '" + script + "'",
      exit_code: 0,
      status: 'completed',
      aggregated_output,
    }
  }
  const ignored = run('ignored', true)
  const passing = run('green', false)
  function replay(fresh: boolean) {
    const step = { ...reviewer, commands: [], verification: undefined }
    const events = [
      ...(fresh ? [] : [{ type: 'item.started', item: passing }]),
      { type: 'item.completed', item: ignored },
      ...(fresh ? [{ type: 'item.started', item: passing }] : []),
      { type: 'item.completed', item: passing },
      { type: 'item.completed', item: { type: 'agent_message', text: reviewer.summary } },
    ].map((row) => JSON.stringify(row))
    results({ events, outcome: 'completed' }, step, g.repo, g)
    return verificationProblem(g, step)
  }
  assert.match(replay(false)!, /Reviewer · No tests executed/)
  assert.equal(replay(true), undefined)
})

test('an observed Lead failure survives a green Builder and missing named passes in the assigned Tester slot', () => {
  const { g, reviewer } = fixture('LBTTR')
  g.baselinePolicy = 'observed-v2'
  const [lead, builder, behavior, boundaries] = g.steps
  const command = 'node --test cart.test.mjs'
  const replay = (step: Step, output: string, exit = 0, checkpoint = g) => {
    const items = [
      { type: 'command_execution', command, aggregated_output: output, exit_code: exit },
      { type: 'agent_message', text: 'Checked' },
    ]
    results(
      {
        outcome: 'completed',
        events: items.map((item) => JSON.stringify({ type: 'item.completed', item })),
      },
      step,
      checkpoint.repo,
      checkpoint,
    )
  }
  replay(lead, '✖ clamps excess (1ms)\nℹ fail 1', 1)
  replay(builder, '✔ clamps excess (1ms)\nℹ pass 1')
  replay(behavior, '✔ normal (1ms)\n﹣ clamps excess (1ms) # SKIP\nℹ pass 1')
  replay(boundaries, '✔ clamps excess (1ms)\nℹ pass 1')
  assert.match(verificationProblem(g, reviewer) ?? '', /clamps excess/)
  assert.equal(behavior.verification?.state, 'incomplete')
  const restored: Goal = JSON.parse(JSON.stringify(g))
  const retry: Step = { ...behavior, job: 'retry', id: 42, suites: [], commands: [], failed: 0 }
  restored.steps.push(retry)
  replay(retry, '✔ normal (1ms)\n✔ clamps excess (1ms)\nℹ pass 2', 0, restored)
  assert.equal(verificationProblem(restored, reviewer), undefined)
  assert.equal(suiteRetries(restored)[0].phase, 'cleared')
  restored.cycle++
  assert.equal(suiteRetries(restored)[0].phase, 'required')
  // Old goals have no policy for planning failures or cross-cycle freshness.
  assert.deepEqual(suiteRetries({ ...restored, baselinePolicy: 'observed-v1' }), [])
  const second = { ...retry, cycle: 2, id: 43, job: 'second', suites: [], commands: [] }
  restored.steps.push(second)
  replay(second, '✔ normal (1ms)\nℹ pass 1', 0, restored)
  assert.equal(second.verification?.state, 'incomplete')
  const fixed = { ...second, id: 44, job: 'final', suites: [], commands: [] }
  restored.steps.push(fixed)
  replay(fixed, '✔ clamps excess (1ms)\nℹ pass 1', 0, restored)
  const verified = suiteRetries(restored)[0]
  assert.equal(verified.phase, 'cleared')
  assert.equal(verified.failure.job, lead.job)
  assert.equal(verified.pass.job, fixed.job)
})

test('a source search for a test and legacy planning do not create rerun obligations', () => {
  for (const [policy, command] of [
    ['observed-v2', "rg 'pnpm test'"],
    ['observed-v1', 'pnpm test'],
    [undefined, 'pnpm test'],
  ] as const) {
    const { g } = fixture()
    g.baselinePolicy = policy
    const item = {
      type: 'command_execution',
      command,
      exit_code: 1,
      aggregated_output: '✖ regression\nℹ fail 1',
    }
    results(
      { outcome: 'completed', events: [JSON.stringify({ type: 'item.completed', item })] },
      g.steps[0],
      g.repo,
      g,
    )
    assert.equal(g.steps[0].suites, undefined)
    assert.deepEqual(suiteRetries(g), [])
  }
})
