import { repairHeadline } from '../server/production/repairHeadline.ts'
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

test('rejected comparisons show each defect with the stable version despite a long positive introduction', () => {
  const reason =
    'Customers could free a draft slot. ' +
    'The keyboard checks passed. '.repeat(20) +
    '\n\nA needs repair for interrupted capacity recovery. Follow-up details.\n\nB needs repair for a delayed reply that overrides a newer observation.'
  const expected =
    'Version 1 needs repair for a delayed reply that overrides a newer observation. Version 2 needs repair for interrupted capacity recovery.'
  assert.equal(repairHeadline(reason, ['A', 'B'], [1, 0]), expected)
  assert.equal(publicText(repairHeadline(reason, ['B', 'A'], [1, 0])), expected)
  assert.equal(
    repairHeadline(reason, ['A'], [0, 1]),
    'Version 1 needs repair for interrupted capacity recovery.',
  )
  for (const raw of [
    'All checks passed.',
    'A fails at /private/tmp/example.',
    'A loses edits but B passes.',
    'A needs repair for ' + 'missing '.repeat(80),
  ]) {
    const text = repairHeadline(raw, ['A'], [1, 0])
    assert.match(text, /^Version 2 needs a fix/)
    assert.doesNotMatch(text, /passed|private|missing| B /)
  }
})

test('public defects use only the affected version and never replace the independent ballot', () => {
  const notes = { A: 'A delayed save replaces newer edits.', B: 'Unrelated suggestion.' }
  assert.equal(
    repairHeadline('Both save.', ['A'], [1, 0], notes),
    'Version 2 — A delayed save replaces newer edits.',
  )
  for (const A of [
    'Version 1 has an issue.',
    'A fails after save.',
    'Check /private/tmp/local.',
    'x'.repeat(161),
  ]) {
    assert.match(repairHeadline('Both save.', ['A'], [1, 0], { A }), /^Version 2 needs a fix/)
  }
})

test('a full channel keeps the latest review boundary and retires repeated status before discussion', () => {
  const { ticket, report } = fixture()
  report('finding', 'Reopen the draft before the deletion has synced.')
  report('started', 'Comparing both copies independently.')
  report('passed', 'Tests passed')
  report('failed', 'The draft disappeared.')
  report('started', 'Comparing both copies independently.')
  report('passed', 'Tests passed')
  report('failed', 'The draft disappeared.')
  for (let i = 0; i < 155; i++) report('finding', 'Observation ' + i)
  assert.equal(ticket.worklog!.length, 160)
  assert.deepEqual(
    ticket.worklog!.slice(0, 5).map((row) => row.seq),
    [1, 4, 5, 6, 7],
  )
  assert.equal(ticket.worklog!.at(-1)?.seq, 162)
})
