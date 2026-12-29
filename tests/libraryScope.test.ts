import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/storage.ts'
import { recordItem, type RecordItem } from '../shared/contracts.ts'
import { scheduleState, visibleTo } from '../shared/libraryScope.ts'
import { changeLibrary } from '../src/workspace/libraryChanges.ts'
import { playbookFromSession } from '../src/workspace/resourceTools.ts'
import type { Task } from '../src/tasks/types.ts'

const book: RecordItem = {
  id: 'book',
  kind: 'Playbooks',
  name: 'Build',
  body: 'Project A only',
  repo: 'a',
  profile: 'Builder',
}
const note: RecordItem = {
  ...book,
  id: 'note',
  kind: 'Knowledge',
  history: [{ name: 'Old', body: 'Private' }],
  savedAt: 99,
}
const job: RecordItem = {
  kind: 'Automations',
  name: 'Smoke',
  id: 'tick',
  body: 'book',
  repo: 'a',
  enabled: true,
  next: 100,
  cadence: 'Once',
}
const agent: RecordItem = { kind: 'Agents', name: 'Builder', id: 'build', body: 'Build it' }
const save = (rows: RecordItem[], entry: RecordItem, shared = false) =>
  changeLibrary(rows, 'a', { action: 'save', entry, shared }, 100)

test('custom references, playbooks and schedules default to the project, while sharing is opt-in', () => {
  for (const row of [note, book]) {
    const draft = { ...row, repo: undefined }
    const [created] = save([], draft)
    assert.equal(created.repo, 'a')
    assert.equal(visibleTo(created, 'b'), false)
    const [shared] = save([], draft, true)
    assert.equal(shared.repo, undefined)
    assert.equal(visibleTo(shared, 'b'), true)
    assert.equal(shared.history?.length || 0, 0)
  }
  assert.equal(save([book], { ...job, repo: undefined }, true)[0].repo, 'a')
  assert.equal(visibleTo({ ...job, repo: undefined }, 'b'), false)
  const session = playbookFromSession({ repo: 'b', title: 'Fix', instructions: 'Fix b' } as Task, [
    agent,
  ])
  assert.equal(save([], { ...book, ...session })[0].repo, 'b')
})
test('foreign IDs cannot be changed, removed, moved, or restored even by shared confirmation', () => {
  for (const item of [book, note, job]) {
    const original = { ...item, repo: 'b' }
    assert.throws(() => save([original], item, true), /unavailable/)
    assert.throws(
      () => changeLibrary([original], 'a', { action: 'remove', id: item.id, shared: true }, 100),
      /unavailable/,
    )
    assert.throws(
      () =>
        changeLibrary(
          [original],
          'a',
          { action: 'restore', id: item.id, version: 1, shared: true },
          100,
        ),
      /unavailable/,
    )
    assert.throws(() => save([item], original), /copy/)
  }
  assert.throws(
    () => changeLibrary([{ ...note }], 'a', { action: 'save', entry: note, expected: note }, 100),
    /changed/,
  )
})
test('shared edits, removals and restores require confirmation and retain scope', () => {
  const shared = { ...note, repo: undefined }
  assert.throws(() => save([shared], { ...shared, body: 'Change' }), /Confirm/)
  assert.throws(
    () => changeLibrary([shared], 'a', { action: 'remove', id: 'note' }, 101),
    /Confirm/,
  )
  assert.throws(
    () => changeLibrary([shared], 'a', { action: 'restore', id: 'note', version: 1 }, 101),
    /Confirm/,
  )
  const [restored] = changeLibrary(
    [shared],
    'a',
    { action: 'restore', id: 'note', version: 1, shared: true },
    101,
  )
  assert.equal(restored.body, 'Private')
  assert.equal(restored.history?.length, 2)
  assert.equal(restored.repo, undefined)
  assert.equal(save([shared], { ...shared, body: 'Updated' }, true)[0].repo, undefined)
})
test('scoped agent rename cannot retarget foreign or shared playbooks', () => {
  const global = { ...book, id: 'global', repo: undefined }
  const foreign = { ...book, id: 'foreign', repo: 'b' }
  const localAgent = { ...agent, repo: 'a' }
  const [, a, b, c] = save([localAgent, book, foreign, global], { ...localAgent, name: 'New' })
  assert.equal(a.profile, 'New')
  assert.equal(b, foreign)
  assert.equal(c, global)
  assert.throws(() => save([agent, book, foreign], { ...agent, name: 'New' }), /Confirm/)
  assert.equal(save([agent, book, foreign], { ...agent, name: 'New' }, true)[2].profile, 'New')
})
test('schedules distinguish paused, waiting, ready and blocked links', () => {
  assert.equal(scheduleState([book], { ...job, enabled: false }, 100).state, 'paused')
  assert.equal(scheduleState([book], job, 99).state, 'waiting')
  assert.equal(scheduleState([book], job, 100).state, 'ready')
  for (const rows of [
    [],
    [note],
    [book, { ...book, repo: 'b' }],
    [{ ...book, repo: 'b' }],
    [book, { ...agent, repo: 'b' }],
  ]) {
    assert.equal(scheduleState(rows, job, 100).state, 'blocked')
    assert.throws(() => save(rows, job))
  }
})
test('SQLite retains a blocked schedule for repair and delivers only the repaired playbook once', () => {
  const db = openStore('.', ':memory:')
  try {
    db.save({ key: 'library', value: [book, { ...job, repo: 'b' }] })
    db.tick(100)
    assert.equal(db.tickets().length, 0)
    const blocked = recordItem.array().parse(db.snapshot().library)[1]
    assert.equal(blocked.next, 100)
    const available = { ...book, id: 'shared', repo: undefined, body: 'Safe' }
    db.save({ key: 'library', value: [book, available, { ...blocked, body: available.id }] })
    db.tick(101)
    db.tick(102)
    assert.deepEqual(
      db.tickets().map((t) => [t.repo, t.prompt]),
      [['b', 'Safe']],
    )
  } finally {
    db.close()
  }
})

test('ambiguous schedule IDs and a foreign renamed default agent block assignment', () => {
  const renamed = { ...agent, repo: 'b', name: 'Sol' }
  const other = { ...job, repo: 'b' }
  const records = [job, other, book]
  assert.equal(scheduleState(records, job, 101).state, 'blocked')
  assert.equal(scheduleState([job, book, renamed], job, 101).state, 'blocked')
  assert.equal(scheduleState([job, book, { ...renamed, repo: 'a' }], job, 101).state, 'ready')
  assert.throws(
    () => changeLibrary([note], 'a', { action: 'save', entry: note, expected: undefined }, 101),
    /changed/,
  )
})
