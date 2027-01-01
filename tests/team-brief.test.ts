import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveTeamBrief, teamBrief } from '../src/team/teamBrief.ts'
test('ordinary project requests open a preview without commandeering staffing or product work', () => {
  assert.equal(
    teamBrief('Can you put together a team for an iOS app with a Python API?'),
    'an iOS app with a Python API',
  )
  assert.equal(
    teamBrief('Generate a team: Inventory dashboard\nPostgres and TypeScript'),
    'Inventory dashboard\nPostgres and TypeScript',
  )
  assert.equal(teamBrief('Please assemble a project team.'), '')
  for (const request of [
    'Hire more agents for this task',
    'Build a team chat app',
    'Do we need to build a team for this?',
    'Don’t generate a team',
    '“Put together a team for checkout”',
    'Create a team settings page',
  ])
    assert.equal(teamBrief(request), undefined)
})

test('planning for that follows the intended conversation and excludes private and unconfirmed material', () => {
  const root = {
    id: 'a',
    repo: 'shop',
    channel: 'general',
    created: 1,
    body: 'Clients book a pickup time.',
    author: 'You',
  }
  const rows = [
    root,
    { ...root, id: 'b', parent: 'a', body: 'Let them pay online.' },
    { ...root, id: 'c', parent: 'a', author: 'Lee', body: 'Perhaps Android?' },
    {
      ...root,
      id: 'd',
      parent: 'a',
      body: 'private',
      memoryReceipt: { phase: 'unconfirmed' as const, scope: 'personal' as const },
    },
    { ...root, id: 'e', channel: '@lee', body: 'dm' },
    { ...root, id: 'f', repo: 'other', body: 'unrelated' },
  ]
  rows.push({ ...root, repo: 'other', id: 'd', body: 'foreign' })
  const brief = teamBrief('Can you assemble a team for that?')!
  const expected = 'Clients book a pickup time.\nLet them pay online.'
  assert.equal(resolveTeamBrief(brief, rows, 'shop', 'general'), expected)
  const later = [...rows, { ...root, id: 'g', body: 'Separate request' }]
  assert.equal(resolveTeamBrief(brief, later, 'shop', 'general', 'a'), expected)
  assert.equal(resolveTeamBrief(brief, later, 'shop', 'general', 'missing'), '')
  assert.equal(resolveTeamBrief(brief, [...rows, root], 'shop', 'general'), '')
  assert.equal(resolveTeamBrief('a desktop app', rows, 'shop', 'general'), 'a desktop app')
  assert.equal(resolveTeamBrief(brief, [], 'shop', 'general'), '')
})
