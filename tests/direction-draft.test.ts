import { test } from 'node:test'
import assert from 'node:assert/strict'
import { directionDraft, type DirectionDraft } from '../src/team/directionDraft.ts'

test('a restored decision requires confirmation for the exact question', () => {
  const restored: DirectionDraft = { phase: 'restored', target: 'builder' }
  assert.equal(
    directionDraft(restored, { type: 'observe', target: 'builder', empty: false }),
    restored,
  )
  const changed = directionDraft(restored, {
    type: 'observe',
    target: 'builder:question',
    empty: false,
  })
  assert.equal(changed.phase, 'changed')
  assert.equal(directionDraft(changed, { type: 'confirm', target: 'builder' }), changed)
  const bound = directionDraft(changed, { type: 'confirm', target: changed.target })
  assert.equal(bound.phase, 'bound')
  assert.equal(directionDraft(bound, { type: 'confirm', target: changed.target }), bound)
})

test('switching turns and returning keeps a nonempty draft unbound until cleared', () => {
  const start: DirectionDraft = { phase: 'bound', target: 'one' }
  const changed = directionDraft(start, { type: 'observe', target: 'two', empty: false })
  const back = directionDraft(changed, { type: 'observe', target: 'one', empty: false })
  assert.equal(back.phase, 'changed')
  assert.deepEqual(directionDraft(back, { type: 'observe', target: 'one', empty: true }), start)
  assert.deepEqual(directionDraft(changed, { type: 'observe', target: 'one', empty: true }), start)
})
