import test from 'node:test'
import assert from 'node:assert/strict'
import type { ProductionState } from '../shared/production/contracts.ts'
import { assertGoalSource } from '../shared/goalSource.ts'
import { comparisonClaim, comparisonReceipt } from '../src/goals/comparison.ts'
import { dispatch } from '../server/production/operations.ts'
import { createLanding } from '../server/production/lander.ts'

const skills = {
  'design-principles': 'Respect path spelling.',
  'project-goals': 'Preserve exact matches.',
  'empirical-research': 'Run the local tests.',
}
const post = {
  repo: 'example',
  id: 'root',
  author: 'You',
  created: 1,
  channel: 'api',
  body: '/URL /url /URL',
}
function report(start: number) {
  const { id, author, created, body } = post
  const thread = {
    channel: post.channel,
    root: id,
    selected: id,
    messages: [{ id, author, created, body: body.slice(start, start + 4), excerptStart: start }],
  }
  assertGoalSource(thread, post.repo, [post])
  return {
    type: 'intake' as const,
    title: 'Route only the specified URL',
    origin: { kind: 'team' as const, thread },
    source: 'Team root',
    claim: comparisonClaim(
      'Accept only the selected path.',
      'Reject every other spelling.',
      thread,
    ),
    models: ['one', 'two', 'three', 'four'],
    verify: 'node --test',
    goal: skills['project-goals'],
    principle: skills['design-principles'],
  }
}

function setup() {
  const state: ProductionState = {
    skills,
    tickets: [],
    trials: [],
    history: [],
    landing: createLanding(),
    revision: 0,
  }
  function save(action: Parameters<typeof dispatch>[1]) {
    dispatch(state, action, '', () => 'a'.repeat(40))
  }
  const initial = report(0)
  save(initial)
  return { state, initial, save }
}

test('claims preserve path case, internal whitespace and newlines when matching receipts', () => {
  const { state, initial, save } = setup()
  const lower = report(5)
  for (const request of [
    lower,
    ...['  ', '\n'].map((gap) => ({
      ...initial,
      claim: initial.claim.replace('only the', 'only' + gap + 'the'),
    })),
  ]) {
    assert.equal(comparisonReceipt(state.tickets, request.claim, request), undefined)
    save(request)
    assert.equal(comparisonReceipt(state.tickets, request.claim, request), state.tickets[0].id)
  }
  assert.equal(state.tickets.length, 4)
  assert.equal(state.tickets[2].origins?.[0].kind, 'team')
  assert.deepEqual(state.tickets[2].origins, [lower.origin])
})

test('replayed reports are idempotent and cannot silently change selected offsets or roles', () => {
  const { state, initial, save } = setup()
  const before = structuredClone(state)
  save(initial)
  const repeated = report(10)
  assert.equal(repeated.claim, initial.claim)
  assert.throws(() => save(repeated), /different excerpt/)
  assert.equal(comparisonReceipt(state.tickets, repeated.claim, repeated), undefined)
  const swapped = { ...initial, models: ['two', 'one', 'three', 'four'], source: 'Other source' }
  assert.throws(() => save(swapped), /model assignments/)
  assert.equal(
    comparisonReceipt(state.tickets, initial.claim, { ...initial, models: swapped.models }),
    undefined,
  )
  assert.deepEqual(state, before)
})

test('link distinct reports even when labels coincide, and reject a replaced session', () => {
  const { state, initial, save } = setup()
  const session = { ...initial, origin: { kind: 'session' as const, session: 5, job: 'original' } }
  assert.equal(comparisonReceipt(state.tickets, initial.claim, session), undefined)
  save(session)
  save(session)
  save({ ...session, source: 'Issue 9' })
  assert.equal(state.tickets.length, 1)
  const [ticket] = state.tickets
  assert.deepEqual(ticket.sources, ['Team root', 'Issue 9'])
  assert.deepEqual(ticket.origins, [initial.origin, session.origin])
  assert.equal(comparisonReceipt(state.tickets, initial.claim, session), ticket.id)
  const changed = { ...session, origin: { ...session.origin, job: 'changed' } }
  assert.throws(() => save(changed), /different excerpt or session version/)
  assert.equal(comparisonReceipt(state.tickets, initial.claim, changed), undefined)
})
