import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ticket } from '../shared/production/contracts.ts'
import { onPage, teamSessions, sessionText, teamMatches } from '../src/tasks/teamSessions.ts'

function issue(phase: Ticket['phase']): Ticket {
  return {
    id: 'goal-a',
    base: 'a'.repeat(40),
    sources: ['Team'],
    source: 'Team',
    goal: 'Dispatch work',
    principle: 'Verify all changes',
    verify: 'node --test',
    models: ['a', 'b', 'c', 'd'],
    title: 'Repair desk',
    claim: 'Two dispatchers',
    boardIssue: 'ISS-42',
    phase,
    conversational: true,
    crew: {
      lead: { id: 'lead', name: 'Mo', role: 'Lead', expertise: [] },
      builders: [],
      reviewers: [],
    },
    worklog: [
      {
        seq: 1,
        at: 10,
        agent: 'lead',
        name: 'Mo',
        role: 'Lead',
        text: 'A late reply moved focus',
        kind: 'finding',
        stage: 'Research',
      },
    ],
  }
}
test('one durable session follows a confirmed issue across research, QA, approval and history', () => {
  const ticket = issue('backlog')
  const rows = () => teamSessions([ticket], 'studio')
  assert.deepEqual(rows(), [])
  ticket.phase = 'researching'
  assert.equal(rows().length, 1)
  const row = rows()[0]
  assert.ok(onPage(row, 'Sessions'))
  assert.ok(!onPage(row, 'History'))
  assert.equal(row.stage, 'Planning')
  assert.equal(row.code, 'ISS-42')
  assert.match(sessionText(row), /late reply moved focus/)
  assert.ok(teamMatches(row, 'Active'))
  assert.ok(teamMatches(row, 'Codex'))
  ticket.phase = 'building'
  ticket.turn = { kind: 'browser', agents: [] }
  assert.equal(rows()[0].stage, 'Testing')
  ticket.phase = 'queued'
  assert.equal(rows()[0].stage, 'Review')
  assert.ok(!teamMatches(rows()[0], 'Active'))
  ticket.phase = 'landed'
  assert.ok(onPage(rows()[0], 'History'))
  assert.ok(!onPage(rows()[0], 'Sessions'))
  assert.deepEqual(teamSessions([ticket], undefined), [])
})

test('review pauses, retries and superseded issues never create a second active session', () => {
  const ticket = issue('failed')
  ticket.drafts = {
    mode: 'research',
    base: ticket.base,
    scope: 'same',
    copies: [{ patch: 'saved', requiredCases: [], feedback: [] }, undefined],
  }
  const [paused] = teamSessions([ticket], 'project')
  assert.ok(teamMatches(paused, 'Paused'))
  assert.ok(!teamMatches(paused, 'Blocked'))
  ticket.error = 'Blocked: missing access'
  assert.ok(teamMatches(teamSessions([ticket], 'project')[0], 'Blocked'))
  ticket.phase = 'returned'
  const correction = { ...issue('building'), id: 'new', previous: ticket.id }
  const rows = teamSessions([ticket, correction], 'project')
  assert.deepEqual(
    rows.filter((r) => onPage(r, 'Sessions')).map((r) => r.ticket.id),
    ['new'],
  )
  assert.equal(rows.filter((r) => onPage(r, 'History'))[0].ticket.id, ticket.id)
})

test('a paused team session retains its stage and never advertises live personnel', () => {
  for (const pausedFrom of ['researching', 'building'] as const) {
    const ticket: Ticket = {
      ...issue('paused'),
      pausedFrom,
      pauseReason: 'manual',
      turn: { kind: 'browser', agents: ['lead'] },
    }
    const [row] = teamSessions([ticket], 'studio')
    assert.equal(row.status, 'Paused')
    assert.equal(row.stage, pausedFrom === 'building' ? 'Building' : 'Planning')
    assert.ok(onPage(row, 'Sessions'))
    assert.ok(teamMatches(row, 'Paused'))
    assert.ok(!teamMatches(row, 'Active'))
    assert.ok(!teamMatches(row, 'Blocked'))
  }
})
