import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { staffingRequest } from '../src/team/staffingRequest.ts'
import { trainingRequest } from '../src/team/trainingRequest.ts'
import { installed } from '../shared/production/training.ts'
import { staffProject, expertiseHint } from '../shared/production/staffing.ts'
import { prepareSkills, writeSkills, readSkills } from '../server/production/training.ts'
import { skillCalls } from '../server/codex/skillTool.ts'
const pool = ['Maya', 'Eli'].map((name) => ({
  name,
  id: name,
  kind: 'Agents' as const,
  role: 'Builder' as const,
  body: '',
  jobTitle: 'Frontend engineer',
  expertise: ['React'],
}))

test('project staffing recognizes specific hires, returns and temporary removal', () => {
  for (const body of [
    'Remove Maya',
    'Take Maya off this project',
    'Could you drop @Maya from our team?',
  ]) {
    assert.deepEqual(staffingRequest(body, pool), {
      phase: 'assign',
      mode: 'exclude',
      person: pool[0],
    })
  }
  for (const body of [
    'Bring Maya back onto the team',
    'Add Maya',
    'Pull in someone with React',
    'Add a front-end developer',
    'Add another frontend engineer',
    'Hire a frontend engineer',
  ]) {
    assert.ok(staffingRequest(body, pool), body)
  }
  assert.equal(staffingRequest('Add a frontend developer', pool)?.phase, 'choose')
  assert.equal(staffingRequest('Hire another frontend engineer', pool)?.phase, 'hire')
  for (const body of [
    'Add a backend endpoint',
    'Add React to this project',
    'Remove Maya from ISS-4',
    'We should remove Maya',
    'Add Maya and publish',
    'Don’t remove Eli',
    'I need Maya to help',
    'Remove button',
    'Tell someone to add Maya',
  ])
    assert.equal(staffingRequest(body, pool), undefined)
})
test('a skill is private to its owner, overrides the global default locally, and stale changes cannot replace it', () => {
  const db = new DatabaseSync(':memory:')
  try {
    prepareSkills(db)
    const global = trainingRequest('Train Eli on SQLite and React globally', pool, [])!.action!
    writeSkills(db, 'A', global, 'user')
    const local = trainingRequest(
      'Teach Eli SQLite: test restart recovery before shipping',
      pool,
      [],
    )!.action!
    writeSkills(db, 'A', local, 'user')
    const current = readSkills(db, 'A')
    assert.equal(installed(current, 'Maya').length, 0)
    const hint = (project: string) => {
      const person = staffProject(pool, 'SQLite app', [], undefined, readSkills(db, project))
        .builders[0]
      assert.equal(person.id, 'Eli')
      return expertiseHint(person)
    }
    assert.match(hint('A'), /test restart recovery/)
    assert.doesNotMatch(hint('B'), /test restart recovery/)
    assert.throws(() => writeSkills(db, 'A', local, 'user'))
    assert.throws(() => writeSkills(db, 'A', { ...local, agent: 'Maya' }, 'agent'))
    const remove = trainingRequest('Remove SQLite from Eli’s skills', pool, current)!.action!
    writeSkills(db, 'A', remove, 'user')
    assert.doesNotMatch(hint('A'), /test restart recovery/)
    assert.match(hint('A'), /transactions/)
    assert.throws(() => writeSkills(db, 'A', remove, 'user'))
  } finally {
    db.close()
  }
})
test('active agents can install for themselves, duplicate calls replay, closed tools fail', () => {
  let active = true
  const tool = skillCalls(resolve('.'), 'qa-specialist', () => {
    assert.ok(active)
  })
  const request = { action: 'install', name: 'Playwright', scope: 'project' }
  assert.equal(tool.call('bad', { ...request, agent: 'other' }).success, false)
  assert.equal(tool.call('bad', { ...request, name: 'private-script' }).success, false)
  const installs: unknown[] = []
  const saved = tool.call('install', request, (skill) => installs.push(skill))
  assert.ok(saved.success)
  assert.deepEqual(
    tool.call('install', request, (skill) => installs.push(skill)),
    saved,
  )
  assert.equal(tool.call('repeat', request, (skill) => installs.push(skill)).success, true)
  assert.deepEqual(installs, [{ name: 'Playwright', scope: 'project' }])
  assert.equal(tool.call('install', { ...request, name: 'React' }).success, false)
  assert.match(tool.context('Test the desk'), /Playwright/)
  assert.equal(skillCalls(resolve('.'), 'other', () => {}).context('Test the desk'), '')
  assert.equal(skillCalls(resolve('src'), 'qa-specialist', () => {}).context('Test the desk'), '')
  active = false
  assert.equal(tool.call('again', request).success, false)
})

test('mixed requests and ordinary DMs are never silently converted into training', () => {
  for (const text of [
    'Learn how the checkout works',
    'Learn React and build a cart',
    'Train Maya on SQLite and fix the login issue',
    'Forget React',
    'Forget that I prefer dark panels',
  ]) {
    assert.equal(trainingRequest(text, pool, [], pool[0]), undefined, text)
  }
})
