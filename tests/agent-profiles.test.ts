import { specialistProfiles } from '../src/workspace/specialistProfiles.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { agentExpertise, recordItem } from '../shared/contracts.ts'
import {
  agentRole,
  assignedAgent,
  builtins,
  identity,
  resolveAgent,
  roles,
} from '../shared/pipelines.ts'
import { firstName } from '../shared/personnel.ts'
import {
  colleague,
  expertiseList,
  legacyLibrary,
  openLibrary,
} from '../src/workspace/agentProfiles.ts'
import { changeLibrary } from '../src/workspace/libraryChanges.ts'
import { buildPrompt } from '../src/workspace/buildPrompt.ts'

test('a new library has distinct people for every role and keeps named playbook owners on reload', () => {
  const rows = openLibrary()
  const agents = rows.filter((row) => row.kind === 'Agents')
  assert.equal(agents.length, specialistProfiles.length)
  assert.equal(new Set(agents.map((item) => item.jobTitle)).size, agents.length)
  assert.equal(new Set(agents.map((item) => item.body)).size, agents.length)
  assert.equal(new Set(agents.map((item) => item.name)).size, agents.length)
  assert.equal(new Set(rows.map((item) => item.id)).size, rows.length)
  for (const role of roles) {
    const team = agents.filter((agent) => agentRole(agent) === role)
    assert.ok(team.length >= 2)
    assert.equal(resolveAgent(agents, role)?.id, builtins[role])
    assert.notDeepEqual(team[0].expertise, team[1].expertise)
    for (const agent of team) {
      assert.match(agent.name, /^[A-Z][a-z]+$/)
      assert.equal(agent.role, role)
      assert.ok(agent.expertise?.length)
      assert.ok(agent.jobTitle)
      const prompt = buildPrompt('test', '', agent)
      assert.ok(prompt.includes(agent.jobTitle))
      assert.ok(prompt.includes(agent.expertise[0]))
    }
  }
  for (const book of rows.filter((item) => item.kind === 'Playbooks')) {
    const before = legacyLibrary().find((row) => row.id === book.id)!
    const owner = assignedAgent(agents, book)!
    assert.equal(owner.name, book.profile)
    assert.equal(agentRole(owner), before.profile)
  }
  const saved = recordItem.array().parse(JSON.parse(JSON.stringify(rows)))
  assert.deepEqual(openLibrary(saved), JSON.parse(JSON.stringify(rows)))
})

test('saved names, custom instructions, retired colleagues and profile IDs survive reopening', () => {
  const saved = legacyLibrary()
  const personal = saved.find((row) => row.id === 'review')!
  personal.name = 'Jo'
  personal.body = 'Check the trace'
  const reopened = openLibrary(saved)
  assert.equal(reopened, saved)
  assert.equal(resolveAgent(reopened, 'Reviewer'), personal)
  const changed = openLibrary().filter((item) => item.id !== 'test-api')
  assert.equal(openLibrary(changed), changed)
  assert.equal(assignedAgent(changed, { profileId: 'test-api', profile: 'Tester' }), undefined)
})

test('add colleague copies a legacy role and runtime while keeping assignment history separate', () => {
  const rows = legacyLibrary()
  const original = rows.find((row) => row.id === 'review')!
  original.model = 'gpt-5'
  original.jobTitle = 'Interaction reviewer'
  original.expertise = ['Interaction design']
  const draft = colleague(rows, original)
  assert.equal(draft.role, 'Reviewer')
  assert.equal(draft.jobTitle, original.jobTitle)
  assert.equal(draft.model, original.model)
  assert.equal(draft.body, original.body)
  assert.deepEqual(draft.expertise, original.expertise)
  assert.notEqual(draft.id, original.id)
  assert.notEqual(draft.name, original.name)
  const save = { action: 'save' as const, entry: draft, expected: undefined }
  const added = changeLibrary(rows, 'demo', save, 1)
  assert.equal(assignedAgent(added, identity(original)), original)
  assert.equal(assignedAgent(added, identity(draft))?.id, draft.id)
  assert.throws(() => changeLibrary(added, 'demo', save, 2), /changed/)
  assert.throws(
    () => changeLibrary(rows, 'demo', { ...save, entry: { ...draft, name: 'reviewer' } }, 3),
    /unique/,
  )
})

test('expertise labels are deduplicated, bounded, and cannot contain multiple lines', () => {
  assert.deepEqual(expertiseList(' React, , Go,react, CSS'), ['React', 'Go', 'CSS'])
  for (const labels of [[''], ['a,b'], ['a\nb'], ['x'.repeat(41)], Array(13).fill('a')]) {
    assert.equal(agentExpertise.safeParse(labels).success, false)
  }
})

test('suggestions avoid case-insensitive collisions even after exhausting the name list', () => {
  const taken: string[] = []
  for (let i = 0; i < 128; i++) {
    const name = firstName(taken).toUpperCase()
    assert.ok(!taken.includes(name))
    taken.push(name)
  }
})

test('Add missing specialists is atomic, preserves every saved row, and rejects stale or duplicate requests', () => {
  const rows = legacyLibrary()
  const original = rows.find((row) => row.id === 'build')!
  original.name = 'Alex'
  original.jobTitle = 'Custom engineer'
  const snapshot = structuredClone(rows)
  const add = { action: 'addSpecialists' as const, expected: rows }
  const updated = changeLibrary(rows, 'demo', add, 1)
  assert.deepEqual(rows, snapshot)
  assert.deepEqual(updated.slice(0, rows.length), snapshot)
  assert.equal(updated.length, rows.length + specialistProfiles.length - roles.length)
  const profiles = updated.filter((row) => row.kind === 'Agents')
  assert.equal(new Set(profiles.map((profile) => profile.name)).size, specialistProfiles.length)
  assert.equal(profiles.find((row) => row.id === 'lead-delivery')?.jobTitle, 'Delivery manager')
  assert.equal(profiles.find((row) => row.id === 'build-design')?.role, 'Builder')
  assert.throws(() => changeLibrary(updated, 'demo', add, 2), /roster changed/)
  assert.throws(
    () => changeLibrary(updated, 'demo', { ...add, expected: updated }, 2),
    /already present/,
  )
})

test('job title is optional single-line text, trimmed on admission', () => {
  const agent = colleague([])
  assert.ok(recordItem.safeParse(agent).success)
  assert.equal(
    recordItem.parse({ ...agent, jobTitle: '  Product designer  ' }).jobTitle,
    'Product designer',
  )
  for (const jobTitle of ['   ', 'a'.repeat(61), 'Two\nlines']) {
    assert.equal(recordItem.safeParse({ ...agent, jobTitle }).success, false)
  }
})
