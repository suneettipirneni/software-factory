import assert from 'node:assert/strict'
import test from 'node:test'
import { dialogButtonKeyDown } from '../src/components/ui/dialogEnter.ts'

function down(key: string, repeat = false) {
  return Object.assign(new Event('keydown', { cancelable: true }), { key, repeat })
}

test('Enter on a dialog button cannot reactivate the launcher after unmount', () => {
  const events = new EventTarget()
  const close = down('Enter')
  dialogButtonKeyDown(events, close)
  assert.equal(close.defaultPrevented, false)
  // The dialog is gone. Only the window can still consume this press.
  assert.equal(events.dispatchEvent(down('Enter', true)), false)
  assert.equal(events.dispatchEvent(down('Tab', true)), true)
  assert.equal(events.dispatchEvent(down('Enter', true)), false)
  events.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Enter' }))
  assert.equal(events.dispatchEvent(down('Enter')), true)
})

test('blur releases the press and unrelated keys never arm the guard', () => {
  const events = new EventTarget()
  dialogButtonKeyDown(events, down('Enter'))
  events.dispatchEvent(new Event('blur'))
  dialogButtonKeyDown(events, down('Tab'))
  assert.equal(events.dispatchEvent(down('Enter', true)), true)
  const repeat = down('Enter', true)
  dialogButtonKeyDown(events, repeat)
  assert.equal(repeat.defaultPrevented, true)
})
