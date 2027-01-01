import { test } from 'node:test'
import assert from 'node:assert/strict'
import { teamBrief } from '../src/team/teamBrief.ts'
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
