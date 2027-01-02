import assert from 'node:assert/strict'
import test from 'node:test'
import { windowBounds } from '../desktop/windowBounds.ts'

test('Factory opens within the usable display, including offset monitors and small desktops', () => {
  const wide = { x: -2560, y: 32, width: 2560, height: 1350 }
  assert.deepEqual(windowBounds(wide), { ...wide, minWidth: 800, minHeight: 560 })
  const small = { x: 42, y: 0, width: 740, height: 540 }
  assert.deepEqual(windowBounds(small), { ...small, minWidth: 740, minHeight: 540 })
  const resized = { x: 56, y: 42, width: 980, height: 680 }
  assert.deepEqual(windowBounds(wide, resized), { ...resized, minWidth: 800, minHeight: 560 })
})
