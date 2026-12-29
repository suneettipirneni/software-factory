import assert from 'node:assert/strict'
import test from 'node:test'
import { commandFeedback, currentWork, isTestCommand, runPhase } from '../src/tasks/activity.ts'
import type { Entry, Task } from '../src/tasks/types.ts'

function command(detail: string, toolState: Entry['toolState'] = 'output-available'): Entry {
  return { kind: 'tool', text: 'Run  node --test ledger.test.mjs', detail, toolState }
}
const failed = command(
  `✔ normal discount (0.437166ms)
✖ discount cannot create debt (0.556709ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1
✖ failing tests:
✖ discount cannot create debt (0.556709ms)
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  -10 !== 0
   at TestContext.<anonymous> (ledger.test.mjs:5:47)
   operator: 'strictEqual',
   diff: 'simple'
}`,
  'output-error',
)
const passing = 'ℹ tests 3\nℹ pass 3\nℹ fail 0\nℹ duration_ms 6'
const task: Task = {
  id: 1,
  stage: 'Testing',
  source: 'Codex',
  agent: 'Codex',
  title: 'Ledger',
  repo: 'repair',
  branch: 'main',
  seconds: 1,
  entries: [failed],
  following: true,
}

test('Node failure includes the test, assertion and counts instead of stack metadata', () => {
  assert.equal(
    currentWork(task).note,
    'discount cannot create debt · -10 !== 0 · 1 passed · 1 failed',
  )
  assert.equal(
    commandFeedback(command('not ok 2 - invalid discount\n# pass 1\n# fail 1', 'output-error'))
      .note,
    'invalid discount · 1 passed · 1 failed',
  )
})

test('failed command, retry in progress, final result and resumed turn have independent evidence', () => {
  const retry = { ...task, entries: [failed, command(passing, 'input-available')] }
  assert.equal(currentWork(retry).note, 'Waiting for final test results')
  retry.entries[1] = command(passing)
  assert.equal(currentWork(retry).note, '3 passed · 0 failed')
  assert.equal(currentWork({ ...retry, base: 2 }).note, undefined)
  assert.equal(commandFeedback(command('', 'output-available')).note, undefined)
  assert.equal(commandFeedback(command(passing, 'output-error')).phase, 'failed')
  assert.doesNotMatch(commandFeedback(command(passing, 'output-error')).note || '', /passed/)
  assert.equal(commandFeedback(command('✔ partial\nℹ tests 1', 'input-available')).phase, 'running')
})

test('ANSI and common runner summaries retain supplied counts without inventing others', () => {
  assert.equal(commandFeedback(command('\u001b[32mTests  7 passed (7)\u001b[0m')).note, '7 passed')
  assert.equal(
    commandFeedback({
      ...command('=== 2 failed, 9 passed in 1.5s ===', 'output-error'),
      text: 'Run pytest',
    }).note,
    '9 passed · 2 failed',
  )
  assert.equal(isTestCommand('Run git status && cat ledger.test.mjs'), false)
  assert.equal(isTestCommand("Run /bin/zsh -lc 'pnpm test:unit'"), true)
  assert.equal(commandFeedback(command('ℹ tests 10\nℹ skipped 10')).note, 'ℹ skipped 10')
})

test('unbounded command output is sampled and short evidence survives a long stack', () => {
  const log = '✖ boundary (1ms)\n-10 !== 0\n' + 'x'.repeat(1000000) + '\nℹ pass 1\nℹ fail 1'
  assert.equal(
    commandFeedback(command(log, 'output-error')).note,
    'boundary · -10 !== 0 · 1 passed · 1 failed',
  )
  assert.ok((commandFeedback(command('x'.repeat(1000000))).note?.length || 0) <= 150)
})

test('terminal runs, pause, resume and review are distinct from successful completion', () => {
  assert.equal(runPhase(task), 'live')
  assert.equal(runPhase({ ...task, paused: true }), 'paused')
  assert.equal(runPhase({ ...task, paused: true, outcome: 'interrupted' }), 'interrupted')
  assert.equal(runPhase({ ...task, stage: 'Review', following: true }), 'live')
  assert.equal(runPhase({ ...task, stage: 'Review', following: false }), 'review')
  assert.equal(runPhase({ ...task, stage: 'Done', following: false }), 'completed')
})

test('TAP diagnostics report actual and expected values and truncation never fabricates counts', () => {
  const tap = command(
    'not ok 2 - boundary\n  expected: 0\n  actual: -10\n  operator: strictEqual\n# fail 1',
    'output-error',
  )
  assert.equal(commandFeedback(tap).note, 'boundary · Actual -10, expected 0 · 1 failed')
  const clipped = 'x'.repeat(3990) + '\nℹ pass 23456\n' + 'x'.repeat(25000) + '\nℹ fail 0'
  assert.doesNotMatch(commandFeedback(command(clipped)).note || '', /passed/)
  assert.equal(runPhase({ ...task, stage: 'Done', outcome: 'failed' }), 'failed')
})
