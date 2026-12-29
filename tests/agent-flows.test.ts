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
