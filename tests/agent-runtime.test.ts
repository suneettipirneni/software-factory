import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openLibrary } from '../src/workspace/agentProfiles.ts'
import { changeLibrary } from '../src/workspace/libraryChanges.ts'
import { staffProject, crew } from '../shared/production/staffing.ts'
import { checkCrew } from '../shared/production/routing.ts'
import { conversationalModels, separateSessions } from '../shared/production/modelAssignment.ts'
import { preferredModels, seatPerson, workerRuntime } from '../shared/production/agentRuntime.ts'
import type { ModelChoice } from '../shared/models.ts'

test('profile edits preserve roster order, scope, concurrent edits and frozen work', () => {
  const rows = openLibrary()
  const team = staffProject(rows, 'Make a responsive web app', [])
  const id = team.builders[0].id
  const expected = rows.find((person) => person.id === id)!
  const change = {
    action: 'runtime',
    id,
    expected,
    value: { model: 'custom', effort: 'xhigh' },
  } as const
  const next = changeLibrary(rows, 'project', change, 0)
  assert.deepEqual(
    next.map((a) => a.id),
    rows.map((a) => a.id),
  )
  const updated = next.find((a) => a.id === id)!
  assert.deepEqual(updated, { ...expected, ...change.value })
  assert.throws(() => changeLibrary(next, 'project', change, 0), /changed/)
  assert.throws(() =>
    changeLibrary(
      rows,
      'project',
      { ...change, value: { model: 'bad model', effort: 'medium' } },
      0,
    ),
  )
  const privateRow = { ...expected, repo: 'other' }
  assert.throws(
    () => changeLibrary([privateRow], 'project', { ...change, expected: privateRow }, 0),
    /unavailable/,
  )
  assert.throws(() => checkCrew(team, next, 'project'), /changed/)
  const assigned = crew.parse(staffProject(next, 'Make a responsive web app', []))
  checkCrew(assigned, next, 'project')
  assert.equal(assigned.builders[0].model, 'custom')
  assert.equal(assigned.builders[0].effort, 'xhigh')
  const reset = changeLibrary(
    next,
    'project',
    { ...change, expected: updated, value: { effort: 'medium' } },
    0,
  )
  assert.equal(reset.find((a) => a.id === id)?.model, undefined)
  assert.equal(assigned.builders[0].model, 'custom')
})

test('staff preferences reserve available comparison slots before automatic fill, retaining blind layouts', () => {
  const team = staffProject(openLibrary(), 'Make a responsive web app', [])
  const ids = ['a', 'b', 'c', 'd', 'e']
  assert.deepEqual(preferredModels(ids, team), ids.slice(0, 4))
  team.builders[1].model = 'e'
  team.reviewers[0].model = 'a'
  team.reviewers[1].model = 'e'
  assert.deepEqual(preferredModels(ids, team), ['b', 'e', 'a', 'c'])
  team.builders[0].model = 'unavailable'
  team.builders[1].model = 'b'
  for (const count of [1, 2, 3]) {
    const pool = preferredModels(ids.slice(0, count), team)
    assert.equal(new Set(pool).size, count)
    assert.ok(separateSessions(conversationalModels(pool)))
  }
  assert.deepEqual(preferredModels(ids.slice(0, 3), team), ['b', 'a', 'c'])
  assert.deepEqual(preferredModels([], team), [])
})

test('explicit worker slots take priority, with only supported efforts sent to Codex', () => {
  const catalog: ModelChoice[] = [
    { id: 'a', default: true, efforts: ['medium', 'high'] },
    { id: 'b', default: false, efforts: ['low', 'xhigh'], recommended: 'xhigh' },
  ]
  const person = { model: 'b', effort: 'high' } as const
  assert.deepEqual(workerRuntime('a', { catalog, person, fixedModel: true }), {
    model: 'a',
    effort: 'high',
  })
  assert.deepEqual(workerRuntime('a', { catalog, person }), { model: 'b', effort: 'xhigh' })
  assert.deepEqual(workerRuntime('a', { catalog, person: { model: 'gone', effort: 'low' } }), {
    model: 'a',
    effort: 'medium',
  })
  assert.deepEqual(workerRuntime('a', {}), { model: 'a', effort: 'medium' })
})

test('two independent reviewers sharing the only model keep their own efforts', () => {
  const crew = staffProject(openLibrary(), 'Make a responsive web app', [])
  crew.reviewers[0].effort = 'low'
  crew.reviewers[1].effort = 'high'
  const models = conversationalModels(preferredModels(['shared'], crew))
  assert.ok(separateSessions(models))
  const assignments = models.map((model, slot) =>
    workerRuntime(model, { person: seatPerson(crew, slot), fixedModel: true }),
  )
  assert.deepEqual(assignments.slice(2), [
    { model: 'shared', effort: 'low' },
    { model: 'shared', effort: 'high' },
  ])
})
