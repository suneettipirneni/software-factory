import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  flowTemplates,
  freezeTeam,
  pipeline,
  snapshot,
  standard,
  turns,
} from '../shared/pipelines.ts'
import { draftPipeline } from '../src/goals/draftPipeline.ts'
import type { RecordItem } from '../shared/contracts.ts'

const agents = standard.steps.map(
  ({ agent: id, role: name }) => ({ id, name, body: '', kind: 'Agents' }) as RecordItem,
)
test('flow contracts preserve legacy delivery, require ordered gates and independent profiles', () => {
  assert.deepEqual(pipeline.parse(standard), standard)
  for (const team of flowTemplates) {
    const frozen = freezeTeam(team, agents)
    assert.deepEqual(snapshot.parse(frozen), frozen)
    assert.equal(turns(3, frozen), team.steps.length * 3 - 2)
    const steps = structuredClone(team.steps)
    steps[1].agent = steps.at(-1)!.agent
    assert.equal(pipeline.safeParse({ ...team, steps }).success, false)
    assert.equal(snapshot.safeParse({ ...frozen, steps: frozen.steps.slice(1) }).success, false)
    assert.equal(pipeline.safeParse({ ...team, flow: undefined }).success, false)
  }
})
test('draft changes include metric settings and invalid thresholds fail closed', () => {
  const team = flowTemplates[1]
  assert.ok(team.flow?.kind === 'climb')
  const input = { repo: 'local', pipeline: freezeTeam(team, agents) }
  assert.equal(draftPipeline(input, [team], agents).phase, 'current')
  const changed = { ...team, flow: { ...team.flow, threshold: 3 } }
  assert.equal(draftPipeline(input, [changed], agents).phase, 'changed')
  for (const threshold of [-1, Infinity, NaN])
    assert.equal(pipeline.safeParse({ ...team, flow: { ...team.flow, threshold } }).success, false)
})

import { advance, briefing, results } from '../server/codex/loop.ts'
import type { Goal, Step } from '../shared/loops.ts'

function run(index: number): Goal {
  const pipeline = freezeTeam(flowTemplates[index], agents)
  return {
    pipeline,
    id: 'fixture',
    started: 0,
    title: 'Flow',
    instructions: 'Check',
    checks: ['OK'],
    write: true,
    reviewBuilders: true,
    budget: 3,
    repo: 'local',
    cycle: 1,
    slot: 0,
    next: pipeline.steps[0].role,
    status: 'running',
    note: '',
    feedback: [],
    steps: [],
  }
}
type Command = [string, string, number?]
function complete(g: Goal, commands: Command[] = [], text = 'Done') {
  const id = g.steps.length + 1
  const pending: Step = {
    id,
    job: String(id),
    role: g.next,
    cycle: g.cycle,
    slot: g.slot,
    started: 0,
    commands: [],
    files: [],
    failed: 0,
    prompt: briefing(g),
  }
  g.steps.push(pending)
  const done = structuredClone(pending)
  const events = [
    ...commands.map(([command, aggregated_output, exit_code = 0]) => ({
      type: 'command_execution',
      command,
      aggregated_output,
      exit_code,
      status: exit_code ? 'failed' : 'completed',
    })),
    { type: 'agent_message', text },
  ].map((item) => JSON.stringify({ type: 'item.completed', item }))
  results({ events, outcome: 'completed' }, done, g.repo, g)
  assert.ok(advance(g, done))
  assert.equal(advance(g, done), false)
  return done
}
const guard: Command = ['pnpm test', '✔ regression\n4 passed']
const benchmark = (value: string): Command => ['pnpm bench', 'FACTORY_METRIC latency_ms ' + value]
test('red requires a failing suite, green and refactor must rerun it, and reviewer cannot bypass tester', () => {
  const g = run(0)
  complete(g, [['pnpm test', 'command missing', 127]])
  assert.equal(g.status, 'blocked')
  g.status = 'running'
  complete(g, [['pnpm test', '✖ regression\nAssertionError\n1 failed', 1]])
  assert.equal(g.slot, 1)
  assert.ok(
    g.steps.every((s) => !s.suites?.length),
    'intentional Red belongs to the TDD gate',
  )
  complete(g, [['pnpm other', '1 passed']])
  assert.equal(g.status, 'blocked')
  g.status = 'running'
  complete(g, [guard])
  complete(g, [guard])
  complete(g)
  complete(g, [], 'VERDICT: PASS')
  assert.equal(g.cycle, 2)
  assert.equal(g.slot, 1)
  complete(g, [guard])
  complete(g, [guard])
  complete(g, [guard])
  complete(g, [], 'VERDICT: PASS')
  assert.equal(g.status, 'review')
})
test('baseline rejects missing, nonfinite, ambiguous and unguarded measurements', () => {
  for (const commands of [
    [guard],
    [guard, benchmark('1e999')],
    [guard, benchmark('1'), benchmark('2')],
    [benchmark('5')],
  ]) {
    const g = run(1)
    complete(g, commands)
    assert.equal(g.status, 'blocked')
    assert.equal(g.slot, 0)
  }
})
test('best advances only on independent review, plateau retains best without claiming the workspace matches', () => {
  const g = run(1)
  complete(g, [guard, benchmark('10')])
  complete(g)
  complete(g, [guard, benchmark('8')])
  complete(g, [], 'VERDICT: PASS')
  assert.equal(g.cycle, 2)
  assert.equal(g.slot, 1)
  assert.equal(g.best?.value, 8)
  const recovered = JSON.parse(JSON.stringify(g)) as Goal
  complete(recovered)
  complete(recovered, [guard, benchmark('9')])
  complete(recovered, [], 'VERDICT: PASS')
  assert.equal(recovered.status, 'exhausted')
  assert.equal(recovered.best?.value, 8)
  assert.match(recovered.note, /plateau/i)
})
test('higher is better uses an absolute threshold, resets misses and requires a final verdict', () => {
  const g = run(1)
  const flow = g.pipeline!.flow
  assert.ok(flow?.kind === 'climb')
  Object.assign(flow, { direction: 'higher', threshold: 2, plateau: 2 })
  complete(g, [guard, benchmark('10')])
  for (const value of ['11', '12', '14']) {
    complete(g)
    complete(g, [guard, benchmark(value)])
    complete(g, [], 'VERDICT: PASS')
  }
  assert.equal(g.status, 'review')
  assert.equal(g.best?.value, 14)
  assert.equal(g.misses, 0)
  assert.deepEqual(
    g.steps.flatMap((s) => (s.trial ? [s.trial.state] : [])),
    ['rejected', 'retained', 'retained'],
  )
})
test('unverified improvements cannot replace baseline and measurement retries stay read-only', () => {
  const g = run(1)
  complete(g, [guard, benchmark('10')])
  complete(g)
  for (const commands of [
    [guard, ['different bench', 'FACTORY_METRIC latency_ms 7'] as Command],
    [['other test', '✔ regression\n4 passed'] as Command, benchmark('7')],
    [guard, benchmark('NaN')],
    [guard, ['echo 7', 'FACTORY_METRIC latency_ms 7'] as Command],
  ]) {
    complete(g, commands)
    assert.equal(g.status, 'blocked')
    assert.equal(g.next, 'Tester')
    g.status = 'running'
  }
  complete(g, [guard, benchmark('7')])
  complete(g, [], 'VERDICT: REVISE')
  assert.equal(g.status, 'exhausted')
  assert.equal(g.best?.value, 10)
})

import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('node:test single assertion goes red then green with the same test, never a load failure', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'flow-red-'))
  try {
    for (const reporter of ['spec', 'tap']) {
      const g = run(0)
      function execute(source: string) {
        writeFileSync(join(cwd, 'single.test.mjs'), source)
        const args = ['--test', '--test-reporter=' + reporter, 'single.test.mjs']
        const result = spawnSync(process.execPath, args, {
          cwd,
          encoding: 'utf8',
          env: { ...process.env, NODE_TEST_CONTEXT: undefined },
        })
        assert.ok(result.status !== null)
        complete(g, [['node ' + args.join(' '), result.stdout + result.stderr, result.status]])
      }
      for (const source of ["import './absent.mjs'", 'const =']) {
        execute(source)
        assert.equal(g.status, 'blocked')
        g.status = 'running'
      }
      const regression =
        "import test from 'node:test';import assert from 'node:assert/strict';test('negative input',()=>assert.equal(-1,0))"
      execute(regression)
      assert.equal(g.slot, 1)
      const fixed = regression.replace('-1', '0')
      execute(fixed.replace('negative input', 'different test'))
      assert.equal(g.status, 'blocked')
      g.status = 'running'
      execute(fixed)
      assert.equal(g.slot, 2)
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

import { createLoops } from '../server/codex/loop.ts'
import { openStore } from '../server/storage.ts'
import { EventEmitter } from 'node:events'
import { setImmediate as tick } from 'node:timers/promises'
import type { Job } from '../server/harness.ts'
test('restart preserves baseline and pending candidate approval, only candidate can write', async () => {
  const db = openStore('.', ':memory:')
  const calls: string[] = []
  const runner = {
    find: () => undefined,
    start(request: { access: string }, id?: string) {
      calls.push(request.access)
      const output =
        calls.length === 1
          ? [guard, benchmark('8')]
          : calls.length === 3
            ? [guard, benchmark('7')]
            : []
      const events = output.map(([command, aggregated_output]) =>
        JSON.stringify({
          type: 'item.completed',
          item: { type: 'command_execution', command, aggregated_output, exit_code: 0 },
        }),
      )
      events.push(
        JSON.stringify({
          type: 'item.completed',
          item: {
            type: 'agent_message',
            text: calls.length === 4 ? 'CHECK 1 PASS guard passed\nVERDICT: PASS' : 'Report',
          },
        }),
      )
      return { id, done: true, outcome: 'completed', updates: new EventEmitter(), events } as Job
    },
  }
  const input = {
    title: 'Latency',
    repo: 'local',
    instructions: 'Measure',
    checks: ['Correct'],
    budget: 1,
    write: true,
    reviewBuilders: true,
    pipeline: freezeTeam(flowTemplates[1], agents),
  }
  const first = createLoops(db, runner)
  try {
    first.handle({ action: 'start', input })
    await tick()
    const [saved] = db.goals()
    assert.equal(saved.best?.value, 8)
    assert.equal(saved.proposal?.access, 'workspace-write')
    assert.deepEqual(calls, ['read-only'])
    first.close()
    const second = createLoops(db, runner)
    const approve = { action: 'approve-builder', id: saved.id, proposal: saved.proposal!.id }
    second.handle(approve)
    assert.throws(() => second.handle(approve))
    await tick()
    await tick()
    assert.deepEqual(calls, ['read-only', 'workspace-write', 'read-only', 'read-only'])
    assert.equal(db.goals()[0].status, 'review')
    assert.equal(db.goals()[0].best?.value, 7)
    second.close()
  } finally {
    db.close()
  }
})
test('a skipped suite or an inline metric cannot establish baseline', () => {
  for (const commands of [
    [['pnpm test', '2 tests skipped'] as Command, benchmark('10')],
    [
      guard,
      [
        "pnpm bench && echo 'FACTORY_METRIC latency_ms 10'",
        'FACTORY_METRIC latency_ms 10',
      ] as Command,
    ],
  ]) {
    const g = run(1)
    complete(g, commands)
    assert.equal(g.status, 'blocked')
  }
})
test('median samples, relative threshold and early target apply only after independent review', () => {
  const g = run(1)
  Object.assign(g.pipeline!.flow!, {
    samples: 3,
    relative: true,
    threshold: 10,
    target: 90,
    plateau: 2,
  })
  function batch(...values: number[]): Command {
    return ['pnpm bench', values.map((n) => 'FACTORY_METRIC latency_ms ' + n).join('\n')]
  }
  complete(g, [guard, batch(0, 0, 1)])
  assert.equal(g.status, 'blocked')
  g.status = 'running'
  complete(g, [guard, batch(100, 600, 99)])
  assert.equal(g.best?.value, 100)
  complete(g)
  complete(g, [guard, batch(95, 94, 500)])
  complete(g, [], 'VERDICT: PASS')
  assert.equal(g.best?.value, 100)
  complete(g)
  complete(g, [guard, batch(90, 1, 9000)])
  assert.equal(g.status, 'running')
  complete(g, [], 'VERDICT: PASS')
  assert.equal(g.status, 'review')
  assert.equal(g.cycle, 2)
  assert.equal(g.best?.value, 90)
  assert.match(g.note, /Target reached/)
})
test('configured regression filter and independent rerun reject substitutes', () => {
  const g = run(0)
  Object.assign(g.pipeline!.flow!, { testName: 'regression', rerun: true })
  complete(g, [['pnpm test', '✖ other\nAssertionError\n1 failed', 1]])
  assert.equal(g.status, 'blocked')
  g.status = 'running'
  complete(g, [['pnpm test', '✖ regression\nAssertionError\n1 failed', 1]])
  complete(g, [guard])
  complete(g, [guard])
  complete(g, [['pnpm test', '✔ other\n1 passed']])
  assert.equal(g.status, 'blocked')
  g.status = 'running'
  complete(g, [guard])
  complete(g, [], 'VERDICT: PASS')
  assert.equal(g.status, 'review')
})
test('stage runtime is frozen without modifying agent profile defaults', () => {
  const team = structuredClone(flowTemplates[0])
  Object.assign(team.steps[1], {
    modelOverride: 'fixture-model',
    effortOverride: 'high',
    label: 'Smallest patch',
  })
  const plan = snapshot.parse(freezeTeam(team, agents))
  assert.equal(plan.steps[1].model, 'fixture-model')
  assert.equal(plan.steps[1].effort, 'high')
  assert.equal(plan.steps[0].model, undefined)
  assert.equal(plan.steps[0].effort, 'medium')
})

test('a reproduced Red assertion in Green or Refactor consumes another cycle without rewriting the test', () => {
  const red: Command = ['pnpm test', '✖ regression\nAssertionError\n1 failed', 1]
  for (const stage of ['Green', 'Refactor']) {
    const g = run(0)
    complete(g, [red])
    if (stage === 'Refactor') complete(g, [guard])
    complete(g, [red])
    assert.equal(g.cycle, 2)
    assert.equal(g.slot, 1)
    assert.equal(g.next, 'Builder')
    assert.equal(g.status, 'running')
    assert.match(g.note, /Returning to Green/)
    assert.match(briefing(g), /regression/)
    complete(g, [red])
    assert.equal(g.cycle, 3)
    complete(g, [red])
    assert.equal(g.status, 'blocked')
    assert.equal(g.cycle, 3)
    assert.equal(g.steps.filter((s) => s.slot === 0).length, 1)
  }
  const other = run(0)
  complete(other, [red])
  complete(other, [['pnpm test', '✖ different\nAssertionError\n1 failed', 1]])
  assert.equal(other.status, 'blocked')
  assert.equal(other.cycle, 1)
})
