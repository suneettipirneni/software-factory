import test from 'node:test'
import assert from 'node:assert/strict'
import { readPoint } from '../src/team/channelRead.ts'

const rect = (top: number, height: number) =>
  ({ top, height, bottom: top + height }) as DOMRectReadOnly
test('a read needs three quarters of the message or one visible page for long answers', () => {
  const view = rect(100, 400)
  assert.equal(readPoint(view, rect(90, 40)), 115)
  assert.equal(readPoint(view, rect(89, 40)), undefined)
  assert.equal(readPoint(view, rect(100, 0)), undefined)
  assert.equal(readPoint(view, rect(-500, 1400)), 300)
  assert.equal(readPoint(view, rect(201, 1400)), undefined)
  assert.equal(readPoint(view, rect(200, 1400)), 350)
  assert.equal(readPoint(rect(50, 0), rect(30, 90)), undefined)
})
