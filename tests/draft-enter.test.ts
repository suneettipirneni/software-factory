import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardDraftEnter } from '../src/goals/draftEnter.ts'

for (const release of ['keyup', 'blur']) {
  test(`save protects the returning launcher until ${release}`, () => {
    const events = new EventTarget()
    function press(key: string, repeat: boolean) {
      return events.dispatchEvent(
        Object.assign(new Event('keydown', { cancelable: true }), {
          key,
          repeat,
        }),
      )
    }
    guardDraftEnter(events)
    assert.equal(press('Enter', true), false)
    events.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Shift' }))
    assert.equal(press('ArrowDown', true), true)
    assert.equal(press('Enter', true), false)
    events.dispatchEvent(Object.assign(new Event(release), { key: 'Enter' }))
    // Probe cleanup before a fresh keydown could clear a stale listener.
    assert.equal(press('Enter', true), true)
    assert.equal(press('Enter', false), true)
    assert.equal(press('Enter', true), true)
  })
}
