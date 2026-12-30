import test from 'node:test'
import assert from 'node:assert/strict'
import { continuation, followUp } from '../src/team/continuation.ts'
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

test('follow-ups freeze the last exchange and allow explicit new topics', () => {
  assert.equal(followUp(linked, 'general', 'What if we swap those?', latest)?.id, 'two')
  assert.equal(followUp(linked, 'general', 'New task', latest), undefined)
  assert.equal(
    followUp(continuation(linked, { type: 'clear' }), 'general', 'Why?', latest),
    undefined,
  )
})
test('stale, missing and replaced answers cannot retarget a draft', () => {
  for (const now of [19, 600021])
    assert.equal(continuation(linked, { ...begin, now }).phase, 'fresh')
  assert.equal(followUp(linked, 'other', 'Why?', latest), undefined)
  for (const row of [
    undefined,
    { ...latest, profile: 'other' },
    { ...latest, answer: { ...answer, id: 'three' } },
    { ...latest, answer: { ...answer, body: 'changed' } },
  ])
    assert.equal(followUp(linked, 'general', 'Why?', row), undefined)
})
