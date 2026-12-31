import assert from 'node:assert/strict'
import test from 'node:test'
import { baselineObservation, baselineAdvice } from '../server/codex/baseline.ts'
import { assessPlan } from '../server/codex/intent.ts'
import type { Goal, Step } from '../shared/loops.ts'

const excerpt = 'subtotal - coupon'
const plan = (citation: string) => `## Intent
Clamp a negative total.
## Baseline
The cart subtracts without a floor.
${citation}
## Work split
- Builder fixes the cart.
## Proof
Run node --test and expect zero.
## Risk
Preserve the positive remainder.`
const summary = plan('Observed: ' + excerpt)
const event = (item: object) => JSON.stringify({ type: 'item.completed', item })
const message = (text: string) => event({ type: 'agent_message', text })
const command = (raw: string, patch: object = {}) =>
  event({
    type: 'command_execution',
    command: raw,
    exit_code: 0,
    aggregated_output: 'return ' + excerpt + ';',
    ...patch,
  })
const terminal = JSON.stringify({ type: 'turn.completed' })
const read = command("/bin/zsh -lc 'cat cart.ts'")

test('Lead binds a literal output excerpt to the correct command before its report', () => {
  const logs = [command('ls', { aggregated_output: 'cart.ts' }), read, message(summary), terminal]
  assert.deepEqual(baselineObservation(summary, logs), { phase: 'matched', command: 2, exit: 0 })
  const red = command('node --test', {
    exit_code: 1,
    status: 'failed',
    aggregated_output: excerpt + '\nℹ fail 1',
  })
  assert.deepEqual(baselineObservation(summary, [red, message(summary), terminal]), {
    phase: 'matched',
    command: 1,
    exit: 1,
  })
})

test('unsupported sources and late or missing observations cannot unlock a write', () => {
  for (const log of [
    [],
    [message(summary), read],
    [terminal, read, message(summary)],
    [command('cat cart.ts', { aggregated_output: 'different' })],
    [command('cat cart.ts', { exit_code: 1 })],
    [command('node --test', { exit_code: 1, status: 'failed' })],
    [command('echo ' + excerpt)],
    [command('cat cart.ts && echo ' + excerpt)],
    [command('git status | cat')],
    [command('cat --help')],
    [event({ type: 'mcp_tool_call', result: excerpt })],
  ])
    assert.equal(
      baselineObservation(summary, [...log, message(summary), terminal]).phase,
      'unmatched',
    )
  for (const line of [
    '',
    'Observed: abc',
    'Observed: ' + 'x'.repeat(161),
    'Observed: a12345\nObserved: b12345',
  ]) {
    assert.equal(baselineObservation(plan(line), [read, message(plan(line))]).phase, 'missing')
  }
})

test('existing frozen Lead plans retain their contract across upgrades', () => {
  const old = { steps: [] } as unknown as Goal
  const lead = { summary: plan('') } as Step
  assert.equal(assessPlan(old, lead).phase, 'ready')
  assert.equal(assessPlan({ ...old, baselinePolicy: 'observed-v1' }, lead).phase, 'retry')
})

test('Lead handoff advice identifies eligible observations without disclosing content', () => {
  const probe = command("node --input-type=module -e 'console.log(result)'", {
    aggregated_output: 'nested shared false duplicate shared false calls 2',
  })
  const logs = [
    command('ls', { aggregated_output: 'a' }),
    read,
    probe,
    command('node --test', { exit_code: 1, aggregated_output: '1 failed' }),
    terminal,
    read,
  ]
  const advice = baselineAdvice(logs)
  assert.match(advice, /#2 \(inspection\), #4 \(test\)/)
  assert.doesNotMatch(advice, /#1|#3|#5|cart|subtotal|nested|1 failed/)
  assert.match(baselineAdvice([probe]), /No eligible output/)
  const report = plan('Observed: nested shared false duplicate shared false calls 2')
  assert.equal(baselineObservation(report, [probe, message(report)]).phase, 'unmatched')
})

test('a complete plan can exceed its writing target without losing evidence or repeating Lead', () => {
  const goal = {
    steps: [],
    factoryFlow: 'automatic-v1',
    baselinePolicy: 'observed-v2',
  } as unknown as Goal
  const lead = {
    summary: summary.padEnd(2568, 'x'),
    baseline: baselineObservation(summary, [read, message(summary)]),
  } as Step
  for (const length of [2568, 3500]) {
    const report = summary.padEnd(length, 'x')
    const result = assessPlan(goal, { ...lead, summary: report })
    assert.equal(result.phase, 'ready')
    assert.equal(result.report, report)
  }
  assert.equal(assessPlan(goal, { ...lead, baseline: { phase: 'unmatched' } }).phase, 'retry')
  const oversized = { ...lead, summary: summary.padEnd(3501, 'x') }
  assert.equal(assessPlan(goal, oversized).phase, 'retry')
  assert.equal(
    assessPlan({ ...goal, steps: [{ ...oversized, planning: 'retry' }] }, oversized).phase,
    'blocked',
  )
})

test('planning can continue as missing sections are supplied until progress stalls', () => {
  const goal = { steps: [] } as unknown as Goal
  for (const section of ['Baseline', 'Work split', 'Proof', 'Risk']) {
    const step = { role: 'Lead', summary: summary.split('## ' + section)[0] } as Step
    assert.equal(assessPlan(goal, step).phase, 'retry')
    goal.steps.push({ ...step, planning: 'retry' })
  }
  assert.equal(assessPlan(goal, goal.steps.at(-1)!).phase, 'blocked')
  assert.equal(assessPlan(goal, { summary } as Step).phase, 'ready')
})
