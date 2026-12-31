import { test } from 'node:test'
import assert from 'node:assert/strict'
import { medianMs, timeBudget } from '../shared/production/measurements.ts'
import { assessLead } from '../server/production/lead.ts'

const budget = { name: 'cold-start', maxMs: 150 }
const samples = [
  '# FACTORY_MS cold-start 390',
  'FACTORY_MS cold-start 120',
  'FACTORY_MS other 12',
  'FACTORY_MS cold-start 153.5',
].join('\n')

test('Timing budgets require a named workload and a positive finite ceiling', () => {
  assert.deepEqual(timeBudget.parse(budget), budget)
  for (const name of ['', 'start time', 'A', 'cold\nstart', 'a'.repeat(49)])
    assert.equal(timeBudget.safeParse({ ...budget, name }).success, false)
  for (const maxMs of [0, -3, Infinity, NaN, 3600001, '1000'])
    assert.equal(timeBudget.safeParse({ ...budget, maxMs }).success, false)
})

test('Measure the named workload only and reject incomplete or malformed sample sets', () => {
  assert.equal(medianMs(samples, budget.name), 153.5)
  assert.equal(medianMs(samples + '\nFACTORY_MS cold-start 140', budget.name), 146.75)
  assert.equal(medianMs(samples, 'other'), undefined)
  assert.equal(medianMs('FACTORY_MS cold-start 12\n'.repeat(2), budget.name), undefined)
  for (const value of ['-1', 'NaN', 'Infinity', '1.2.3', '30 ms', '9'.repeat(400)]) {
    assert.equal(medianMs(samples + '\nFACTORY_MS cold-start ' + value, budget.name), undefined)
  }
})

test('The Lead must measure the pinned suite before reporting and retain the original failing result', () => {
  const event = (item: object) => JSON.stringify({ type: 'item.completed', item })
  const run = (command: string, output: string, exit = 0) =>
    event({
      type: 'command_execution',
      command,
      aggregated_output: output,
      exit_code: exit,
      status: exit ? 'failed' : 'completed',
    })
  const read = run('cat main.js', 'startApp()')
  const plan = event({
    type: 'agent_message',
    text: '## Intent\nImprove startup\n## Baseline\nObserved: startApp()\n## Work split\n- Builder measures startup\n## Proof\nnode --test\n## Risk\nAccount for caching',
  })
  const inspect = (events: string[]) => assessLead(events, 'node --test', budget)
  const failing = run('/bin/zsh -lc "node --test"', samples + '\n# fail 1', 1)
  const result = inspect([read, failing, plan])
  assert.equal(result?.type, 'ready')
  assert.equal(result.observation.baselineMs, 153.5)
  assert.equal(result.observation.baselineTest?.exitCode, 1)
  assert.equal(result.observation.baselineTest.output, samples + '\n# fail 1')
  const passing = run('node --test', samples + '\n# pass 1')
  assert.equal(inspect([read, passing, plan])?.type, 'ready')
  for (const events of [
    [read, plan],
    [read, plan, passing],
    [read, run('npm test', samples + '\n# pass 1'), plan],
    [read, run('node --test', samples + '\n# fail 1'), plan],
    [read, run('node --test', samples + '\n# pass 0'), plan],
    [read, passing, run('node --test', 'missing measurements\n# pass 1'), plan],
    [read, run('node --test', samples + '\n' + 'x'.repeat(6000) + '\n# pass 1'), plan],
  ])
    assert.equal(inspect(events), undefined)
})
