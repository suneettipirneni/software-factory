import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Issue, RecordItem } from '../shared/contracts.ts'
import type { Task } from '../src/tasks/types.ts'
import {
  availableOwners,
  linkedTask,
  followUp,
  ownerFor,
  canQueue,
  transition,
  captureLesson,
} from '../src/workspace/frictionState.ts'

const original: Issue = { id: 'agent-1', repo: 'shop', body: 'Cart fails', done: false, source: 40 }
const fix: Task = {
  id: 41,
  repo: 'shop',
  branch: 'main',
  title: 'Investigate',
  agent: 'Codex',
  stage: 'Queued',
  source: 'Local',
  seconds: 0,
  entries: [],
  parent: 40,
  profile: 'Sol',
  profileId: 'qa',
}
const owner: RecordItem = { id: 'qa', kind: 'Agents', repo: 'shop', name: 'Sol', body: 'Test' }
const linked = { ...original, fix: 41 }
const waiting = followUp(linked, [fix])
test('links reject foreign projects, ambiguous task IDs and misdirected follow-ups', () => {
  const other = { ...fix, repo: 'blog' }
  assert.equal(linkedTask([other], 'shop', 41), undefined)
  assert.equal(linkedTask([other, fix], 'shop', 41), undefined)
  for (const t of [other, { ...fix, parent: 99 }]) {
    assert.equal(followUp(linked, [t]).phase, 'unavailable')
    assert.equal(transition(original, followUp(original, []), { type: 'queued', fix: t }), original)
  }
})
test('agent selection excludes foreign and ambiguous names and deleted queued identities', () => {
  const replacement = { ...owner, id: 'new' }
  assert.deepEqual(availableOwners([owner], 'blog'), [])
  assert.deepEqual(availableOwners([owner, replacement], 'shop'), [])
  assert.equal(ownerFor(linked, waiting, [replacement]), undefined)
  assert.equal(ownerFor(linked, waiting, [owner]), owner)
})
test('resolve and reopen preserve notes and reuse outstanding work, completed work permits a fresh fix', () => {
  const queued = transition(original, followUp(original, []), { type: 'queued', fix })
  assert.equal(queued.fix, 41)
  assert.equal(queued.owner, 'Sol')
  const note = transition(queued, waiting, { type: 'notes', resolution: '  Added test  ' })
  const closed = transition(note, waiting, { type: 'resolve' })
  assert.equal(closed.resolution, 'Added test')
  assert.equal(transition(closed, waiting, { type: 'priority', priority: 'Urgent' }), closed)
  const finished = followUp(closed, [{ ...fix, stage: 'Done' }])
  assert.equal(canQueue(closed, finished), false)
  const reopened = transition(closed, waiting, { type: 'reopen' })
  assert.equal(canQueue(reopened, waiting), false)
  assert.equal(canQueue(reopened, finished), true)
  assert.equal(transition(reopened, finished, { type: 'queued', fix: { ...fix, id: 42 } }).fix, 42)
})
test('queued work can be reassigned, live work cannot be replaced or reassigned', () => {
  const change = { type: 'assign', owner: 'Ana' } as const
  assert.equal(transition(linked, waiting, change).owner, 'Ana')
  assert.equal(transition(linked, waiting, { type: 'priority', priority: 'Low' }).priority, 'Low')
  const active = followUp(linked, [{ ...fix, following: true }])
  assert.equal(active.phase, 'active')
  assert.equal(transition(linked, active, change), linked)
  assert.equal(transition(linked, active, { type: 'queued', fix: { ...fix, id: 42 } }), linked)
})
test('a rejected knowledge write is not a success and can be retried with resolution and scope intact', () => {
  assert.equal(
    captureLesson(original, () => false),
    'rejected',
  )
  assert.equal(
    captureLesson({ ...original, resolution: 'Fixed' }, (entry) => {
      assert.equal(entry.repo, 'shop')
      assert.equal(entry.body, 'Cart fails\n\nFixed')
      return true
    }),
    'accepted',
  )
})
