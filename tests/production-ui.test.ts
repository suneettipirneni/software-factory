import { changeDrafts } from '../src/production/changeDrafts.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deskTransition, ticketActions, type Desk } from '../src/production/desk.ts'
import { createLanding } from '../server/production/lander.ts'
const data = {
  revision: 2,
  skills: { 'design-principles': '', 'project-goals': '', 'empirical-research': '' },
  tickets: [],
  trials: [],
  landing: createLanding(),
  history: [],
}
test('production request rejects stale updates, concurrent writes and navigation while saving', () => {
  const idle: Desk = { phase: 'idle', token: 0, screen: 'Work' }
  const start = deskTransition(idle, { type: 'request', token: 1, read: true })
  const ready = deskTransition(start, { type: 'success', token: 1, data })
  const refresh = deskTransition(ready, { type: 'request', token: 2, read: true })
  const save = deskTransition(refresh, { type: 'request', token: 3, read: false })
  assert.equal(save.phase, 'writing')
  assert.equal(deskTransition(save, { type: 'visit', screen: 'Skills' }), save)
  assert.equal(deskTransition(save, { type: 'request', token: 4, read: false }), save)
  assert.equal(deskTransition(save, { type: 'success', token: 2, data }), save)
  const failure = deskTransition(save, { type: 'failure', token: 3, error: 'Changed' })
  assert.equal(failure.phase, 'error')
  assert.equal(failure.data, data)
  const recovering = deskTransition(failure, { type: 'request', token: 4, read: true })
  assert.equal(
    deskTransition(recovering, { type: 'success', token: 4, data: { ...data, revision: 1 } }).phase,
    'error',
  )
  assert.equal(deskTransition(recovering, { type: 'success', token: 4, data }).phase, 'ready')
})
test('active background reads reconnect with stale responses ignored and no write replay', () => {
  const active = { ...data, tickets: [{ phase: 'researching' }] } as unknown as NonNullable<
    Desk['data']
  >
  const reading: Desk = { phase: 'refreshing', data: active, token: 4, screen: 'Work' }
  const dropped = deskTransition(reading, { type: 'failure', token: 4, error: 'offline' })
  assert.equal(dropped.phase, 'reconnecting')
  assert.equal(dropped.missedReads, 1)
  const retry = deskTransition(dropped, { type: 'request', read: true, token: 5 })
  assert.equal(deskTransition(retry, { type: 'success', token: 4, data }), retry)
  assert.equal(
    deskTransition(retry, { type: 'failure', token: 5, error: 'offline' }).missedReads,
    2,
  )
  const fresh = deskTransition(retry, { type: 'success', token: 5, data })
  assert.equal(fresh.missedReads, undefined)
  assert.equal(fresh.phase, 'ready')
  assert.equal(
    deskTransition(
      { ...reading, phase: 'writing' },
      { type: 'failure', token: 4, error: 'offline' },
    ).phase,
    'error',
  )
})
test('a rejected start can refresh the project without replacing newer data or hiding the error', () => {
  const saving: Desk = { phase: 'writing', token: 3, screen: 'Work', project: 'one', data }
  const failed = {
    type: 'failure',
    token: 3,
    error: 'Changed',
    refreshed: { ...data, revision: 3 },
  } as const
  const rejected = deskTransition(saving, failed)
  assert.equal(rejected.phase, 'error')
  assert.equal(rejected.error, 'Changed')
  assert.equal(rejected.data, failed.refreshed)
  assert.equal(
    deskTransition(saving, { ...failed, refreshed: { ...data, revision: 1 } }).data,
    data,
  )
  assert.equal(deskTransition(saving, { ...failed, token: 2 }), saving)
  const other = deskTransition(saving, { type: 'checkout', project: 'two' })
  assert.equal(deskTransition(other, failed), other)
})
test('work actions never authorize a build before a research decision or restart terminal work', () => {
  assert.deepEqual(ticketActions({ phase: 'decision' }), ['retry', 'reject'])
  assert.deepEqual(
    ticketActions({
      phase: 'decision',
      research: {
        verdict: 'tie',
        winner: null,
        rounds: 1,
        evidence: [],
        assessment: 'Done',
        patch: '',
      },
    }),
    ['build', 'reject'],
  )
  for (const phase of ['building', 'researching'] as const)
    assert.deepEqual(ticketActions({ phase }), ['pause', 'cancel'])
  assert.deepEqual(ticketActions({ phase: 'paused' }), ['resume', 'cancel'])
  for (const phase of ['failed', 'cancelled'] as const)
    assert.deepEqual(ticketActions({ phase }), ['retry', 'reject'])
  assert.deepEqual(ticketActions({ phase: 'returned' }), ['retry'])
  for (const phase of ['landed', 'rejected', 'queued'] as const)
    assert.deepEqual(ticketActions({ phase }), [])
})
test('only trial navigation retains the selected edit and changing checkouts invalidates old replies', () => {
  const ready: Desk = { phase: 'ready', token: 1, screen: 'Work', data, project: 'one' }
  const trials = deskTransition(ready, { type: 'visit', screen: 'Trials', trialId: 'edit' })
  assert.equal(trials.trialId, 'edit')
  const skills = deskTransition(trials, { type: 'visit', screen: 'Skills', trialId: 'other' })
  assert.equal(skills.trialId, undefined)
  const writing = deskTransition(trials, { type: 'request', token: 2, read: false })
  const other = deskTransition(writing, { type: 'checkout', project: 'two' })
  assert.deepEqual(other, { phase: 'idle', token: 2, screen: 'Work', project: 'two' })
  assert.equal(deskTransition(other, { type: 'success', token: 2, data }), other)
})

test('polling across peer progress preserves a rejected command until explicit refresh', () => {
  const pending: Desk = { phase: 'writing', screen: 'Work', token: 3, data }
  const failed = deskTransition(pending, { type: 'failure', token: 3, error: 'Review your reply.' })
  const poll = deskTransition(failed, { type: 'request', token: 4, read: true, background: true })
  const ready = deskTransition(poll, { type: 'success', token: 4, data: { ...data, revision: 5 } })
  assert.equal(ready.error, failed.error)
  assert.equal(ready.data?.revision, 5)
  assert.equal(deskTransition(ready, { type: 'request', token: 5, read: true }).error, undefined)
})

test('sign-off holds preserve unsent text and the reviewed version across goals and delayed saves', () => {
  let rows = changeDrafts(new Map(), { type: 'review', key: 'A', editing: { commit: 'old' } })
  rows = changeDrafts(rows, { type: 'edit', key: 'A', changes: 'Add coverage' })
  const sent = rows.get('A')!
  rows = changeDrafts(rows, { type: 'edit', key: 'B', changes: 'Keep this too' })
  assert.deepEqual(rows.get('A'), { changes: 'Add coverage', editing: { commit: 'old' } })
  rows = changeDrafts(rows, { type: 'edit', key: 'A', changes: 'More details' })
  rows = changeDrafts(rows, { type: 'sent', key: 'A', draft: sent })
  assert.equal(rows.get('A')?.changes, 'More details')
  rows = changeDrafts(rows, { type: 'sent', key: 'A', draft: rows.get('A')! })
  assert.equal(rows.has('A'), false)
  assert.equal(rows.get('B')?.changes, 'Keep this too')
})
