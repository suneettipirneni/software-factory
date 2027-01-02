import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveModel } from '../shared/models.ts'

test('pinned models stay distinct from a changing inherited model; ambiguous defaults supply no effort recommendation', () => {
  const a = { id: 'one', default: true, efforts: ['medium' as const] }
  const b = { id: 'two', default: true, efforts: ['high' as const] }
  assert.equal(resolveModel([a]), a)
  assert.equal(resolveModel([a, b]), undefined)
  assert.equal(resolveModel([a, b], 'two'), b)
  const other = [{ ...a, default: false }, b]
  assert.equal(resolveModel(other), b)
  assert.equal(resolveModel(other, 'one')?.id, 'one')
  assert.equal(resolveModel(other, 'missing'), undefined)
  assert.equal(resolveModel([]), undefined)
})
