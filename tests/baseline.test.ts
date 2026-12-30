import assert from 'node:assert/strict'
import test from 'node:test'
import { baselineObservation } from '../server/codex/baseline.ts'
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
