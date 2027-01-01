import assert from 'node:assert/strict'
import test from 'node:test'
import { launchTransition as next, type Launch } from '../src/goals/goalLaunch.ts'
import { goalInput, type Goal } from '../shared/loops.ts'
import { draftInput, type GoalDraft } from '../shared/goalDrafts.ts'

const initial: Launch = { phase: 'editing' }
const draft: GoalDraft = {
  id: crypto.randomUUID(),
  revision: crypto.randomUUID(),
  updated: 1,
  input: {
    repo: 'local',
    title: 'Check the total',
    instructions: 'Inspect the calculation',
    checks: ['Run tests'],
    write: false,
    budget: 2,
  },
}
const goal: Goal = {
  ...draft.input,
  requestId: draft.id,
  id: 'g',
  steps: [],
  status: 'running',
  started: 2,
  note: '',
  feedback: [],
  cycle: 1,
  next: 'Lead',
}
const saving = next(initial, { type: 'save', intent: 'start' })
const launching = next(saving, { type: 'persisted', draft })
test('editing or saving a brief grants no launch authority, even when another window starts it', () => {
  const partial = { ...draft.input, title: '', instructions: '', checks: [] }
  assert.ok(draftInput.safeParse(partial).success)
  assert.ok(!goalInput.safeParse(partial).success)
  for (const state of [initial, saving]) {
    assert.equal(next(state, { type: 'accepted', goal }), state)
    assert.equal(next(state, { type: 'retry' }), state)
  }
  const saved = next(next(initial, { type: 'save', intent: 'save' }), { type: 'persisted', draft })
  assert.equal(saved.phase, 'saved')
  assert.equal(next(saved, { type: 'save', intent: 'start' }), saved)
})
test('an uncertain start replays only its checkpoint and accepts only the admitted permissions', () => {
  const uncertain = next(launching, { type: 'disconnected' })
  assert.equal(uncertain.phase, 'uncertain')
  assert.equal(next(uncertain, { type: 'save', intent: 'start' }), uncertain)
  assert.equal(next(uncertain, { type: 'accepted', goal: { ...goal, write: true } }), uncertain)
  assert.deepEqual(next(uncertain, { type: 'retry' }), launching)
  const accepted = next(uncertain, { type: 'accepted', goal })
  assert.equal(accepted.phase, 'accepted')
  assert.equal(next(accepted, { type: 'failed', message: 'late' }), accepted)
})
test('a rejected dispatch leaves the last saved revision available for corrections', () => {
  const failed = next(launching, { type: 'failed', message: 'unavailable' })
  assert.deepEqual(next(failed, { type: 'save', intent: 'save' }), {
    phase: 'saving',
    intent: 'save',
    revision: draft.revision,
  })
})

test('a draft session label cannot be submitted as agent context', () => {
  const saved = draftInput.parse({ ...draft.input, sessionLabel: { repo: 'local', id: 147 } })
  assert.deepEqual(saved.sessionLabel, { repo: 'local', id: 147 })
  assert.equal(goalInput.safeParse(saved).success, false)
  assert.equal(goalInput.safeParse(draft.input).success, true)
})
