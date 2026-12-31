import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observeWork, reporter, reviewSummary, publicText } from '../server/production/activity.ts'
import type { Ticket } from '../shared/production/contracts.ts'

test('a long review leads with an intact customer example and leaves the full comparison in Proof', () => {
  const example = 'The $4.99 item now costs $0 when its quantity is zero.'
  const detail = example + ' ' + 'Long technical comparison '.repeat(20)
  assert.equal(reviewSummary(detail), example)
  assert.equal(publicText(detail), example)
  assert.equal(reviewSummary('Both passed. Zero stayed zero.'), 'Both passed. Zero stayed zero.')
})

function fixture() {
  const ticket = { phase: 'researching' } as Ticket
  const stop = new AbortController()
  const report = reporter(
    ticket,
    stop.signal,
    'Research',
    { id: 'lead', role: 'Lead', name: 'Reese', expertise: [] },
    'Lead',
  )
  const observe = observeWork(report, 'node --test')
  const completed = (item: object) => observe(JSON.stringify({ type: 'item.completed', item }))
  return { ticket, stop, report, observe, completed }
}
test('only explicit public messages and bounded tool descriptions reach Team', () => {
  const { completed, ticket, observe } = fixture()
  const command = { type: 'command_execution', id: '1', command: 'cat answer.ts' }
  observe(JSON.stringify({ type: 'item.started', item: command }))
  completed({ ...command, aggregated_output: 'sensitive file content' })
  completed({ type: 'reasoning', text: 'TEAM: private' })
  completed({ type: 'agent_message', text: 'private report' })
  completed({ type: 'agent_message', text: 'TEAM: Password=confidential' })
  completed({ type: 'agent_message', text: 'TEAM: /Users/demo/project' })
  completed({ type: 'agent_message', text: 'TEAM: Customers can book the last seat twice.' })
  completed({ type: 'command_execution', command: 'cat .env', aggregated_output: 'private' })
  completed({
    type: 'command_execution',
    command: 'node --test',
    exit_code: 0,
    status: 'completed',
    aggregated_output: '# pass 0',
  })
  completed({
    type: 'command_execution',
    command: 'node --test',
    exit_code: 0,
    status: 'completed',
    aggregated_output: 'sensitive output\n# pass 1',
  })
  assert.deepEqual(
    ticket.worklog?.map((row) => [row.name, row.kind, row.text]),
    [
      ['Reese', 'action', 'Reading answer.ts'],
      ['Reese', 'finding', 'Customers can book the last seat twice.'],
      ['Reese', 'failed', 'node --test · No usable test summary'],
      ['Reese', 'passed', 'node --test · Tests passed'],
    ],
  )
})
test('retention prioritizes findings, coalesces duplicates, and rejects stale observations', () => {
  const { ticket, stop, report } = fixture()
  report('finding', 'Existing tests miss the boundary.')
  report('finding', 'Existing tests miss the boundary.')
  for (let i = 0; i < 200; i++) report('action', 'Reading example-' + i + '.ts')
  assert.equal(ticket.worklog?.length, 160)
  assert.equal(ticket.worklog?.[0].seq, 1)
  assert.equal(ticket.worklog?.at(-1)?.seq, 201)
  ticket.phase = 'cancelled'
  report('handoff', 'should never appear')
  ticket.phase = 'researching'
  stop.abort()
  report('finding', 'should never appear')
  assert.equal(ticket.worklog?.at(-1)?.seq, 201)
})

test('a blank project is a baseline observation, never a passing verification', () => {
  const { ticket, report, observe } = fixture()
  const event = JSON.stringify({
    type: 'item.completed',
    item: {
      type: 'command_execution',
      command: 'node --test',
      exit_code: 0,
      status: 'completed',
      aggregated_output: 'ℹ tests 0\nℹ pass 0',
    },
  })
  observeWork(report, 'node --test', 'baseline')(event)
  observe(event)
  assert.deepEqual(
    ticket.worklog?.map((row) => row.kind),
    ['finding', 'failed'],
  )
})
