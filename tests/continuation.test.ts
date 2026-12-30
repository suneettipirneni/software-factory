import test from 'node:test'
import assert from 'node:assert/strict'
import { continuation, captureContinuation, restoreContinuation } from '../src/team/continuation.ts'
const question = {
  id: 'one',
  repo: 'web',
  channel: 'general',
  created: 10,
  author: 'You',
  body: 'Price?',
}
const answer = { ...question, id: 'two', parent: 'one', created: 20, author: 'Lead', body: '300' }
const latest = { question, answer, profile: 'lead' }
const begin = { type: 'begin' as const, key: 'general', now: 30, latest }
const linked = continuation({ phase: 'fresh' }, begin)

const draft = {
  repo: 'web',
  channel: 'general',
  id: 'draft',
  updated: 40,
  body: 'What if we swap those?',
  continuation: captureContinuation(begin),
}
function restore(row = answer, profile = 'lead', body = draft.body) {
  return restoreContinuation(
    { ...draft, body },
    undefined,
    [],
    new Map([[row, question]]),
    new Map([[row.id, profile]]),
  )
}
test('follow-ups survive reload, allow a new topic and clear explicitly', () => {
  assert.deepEqual(restore(), { phase: 'linked', answer })
  assert.equal(restore(answer, 'lead', 'New task').phase, 'fresh')
  assert.equal(continuation(linked, { type: 'clear' }).phase, 'fresh')
  assert.equal(
    restoreContinuation({ ...draft, continuation: undefined }, undefined, [], new Map(), new Map())
      .phase,
    'fresh',
  )
})
test('stale, missing and replaced answers cannot retarget a draft', () => {
  for (const now of [19, 600021]) assert.equal(captureContinuation({ ...begin, now }), undefined)
  for (const patch of [
    { channel: 'other' },
    { repo: 'other' },
    { id: 'three' },
    { parent: 'other' },
    { body: 'changed' },
  ])
    assert.equal(restore({ ...answer, ...patch }).phase, 'unavailable')
  assert.equal(restore(answer, 'other').phase, 'unavailable')
  assert.equal(restoreContinuation(draft, undefined, [], new Map(), new Map()).phase, 'unavailable')
})
