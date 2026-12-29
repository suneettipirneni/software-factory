import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewURL } from '../server/browser.ts'
import { snapshot, freezeTeam, standard, turns } from '../shared/pipelines.ts'
import { sessionParams } from '../server/harness.ts'
import { startRequest } from '../shared/contracts.ts'
test('browser accepts a distinct loopback application only', () => {
  for (const url of [
    'file:///tmp/app',
    'http://localhost:5173',
    'http://example.com:3090',
    'http://user:secret@localhost:3090',
    'http://localhost',
    'http://127.0.0.1:443',
  ])
    assert.throws(() => previewURL(url, [5173]))
  assert.equal(previewURL('http://127.0.0.1:3000/app', [5173]).pathname, '/app')
})
test('pipelines freeze profiles and cannot skip the independent verification gate', () => {
  const team = freezeTeam(standard, [
    { name: 'Nova', kind: 'Agents', id: 'build', body: 'Inspect', model: 'chosen', effort: 'high' },
  ])
  assert.equal(snapshot.parse(team).steps[1].model, 'chosen')
  assert.equal(turns(3, team), 10)
  assert.throws(() =>
    snapshot.parse({ ...team, steps: team.steps.filter((s) => s.role !== 'Tester') }),
  )
  assert.throws(() => snapshot.parse({ ...team, steps: team.steps.reverse() }))
})
test('Codex model overrides validate and propagate to the thread', () => {
  const request = startRequest.parse({
    access: 'read-only',
    effort: 'xhigh',
    model: 'test-codex',
    prompt: 'Test',
  })
  assert.equal(sessionParams('.', request).model, 'test-codex')
  assert.throws(() => startRequest.parse({ ...request, model: '--config bad' }))
})
