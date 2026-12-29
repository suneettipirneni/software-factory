import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browserDraft, issueReport, issueSelection } from '../src/team/browserBrief.ts'
import type { RecordItem } from '../shared/contracts.ts'

const issue = {
  kind: 'network' as const,
  id: 7,
  summary: 'GET fetch · HTTP 503',
  at: 12345678,
  count: 1,
}
const toggle = { type: 'toggle' as const, row: issue }
const selected = issueSelection({ phase: 'empty' }, toggle)
test('an issue snapshot cannot change or expire before drafting', () => {
  assert.equal(issueReport(selected, [issue]).phase, 'ready')
  for (const rows of [
    [],
    [issue, issue],
    [{ ...issue, count: 2 }],
    [{ ...issue, at: 2 }],
    [{ ...issue, summary: 'GET fetch · HTTP 403' }],
  ])
    assert.equal(issueReport(selected, rows).phase, 'stale')
  assert.equal(issueSelection(selected, toggle).phase, 'empty')
  assert.equal(issueSelection(selected, { type: 'clear' }).phase, 'empty')
  let state = selected
  for (let id = 10; id <= 16; id++)
    state = issueSelection(state, { ...toggle, row: { ...issue, id } })
  assert.equal(issueSelection(state, { ...toggle, row: { ...issue, id: 20 } }), state)
})
test('only recognized metadata can enter a browser issue report', () => {
  for (const patch of [
    { location: 'http://private' },
    { summary: 'Console warning\nsecret' },
    { summary: 'POST fetch · HTTP 502\nURL' },
    { count: -1 },
    { at: NaN },
  ]) {
    const row = { ...issue, ...patch }
    assert.equal(
      issueReport(issueSelection({ phase: 'empty' }, { ...toggle, row }), [row]).phase,
      'stale',
    )
  }
  const row = { ...issue, secret: 'credential', count: 3 }
  const report = issueReport(issueSelection({ phase: 'empty' }, { ...toggle, row }), [row])
  assert.equal(report.phase, 'ready')
  assert.match(report.report, /HTTP 503 · ×3/)
  assert.doesNotMatch(report.report, /credential/)
})
test('respect renamed profiles, project scope, ambiguity and existing operator drafts', () => {
  const agents: RecordItem[] = ['test', 'review'].map((id, i) => ({
    kind: 'Agents',
    id,
    name: i ? 'Morgan' : 'Dana',
    body: 'Inspect',
    repo: 'p',
  }))
  const draft = (profiles: RecordItem[], prior = '') =>
    browserDraft('p', 'review', profiles, 'Evidence', prior)
  assert.match(draft(agents), /^@Dana @Morgan /)
  assert.equal(draft(agents, 'Existing'), 'Existing\n\nEvidence')
  assert.equal(draft(agents, draft(agents)), draft(agents))
  for (const profiles of [
    [],
    agents.slice(1),
    [...agents, agents[0]],
    agents.map((agent) => ({ ...agent, repo: 'other' })),
    agents.map((agent) => ({ ...agent, name: 'Duplicate' })),
  ])
    assert.doesNotMatch(draft(profiles), /@/)
})
