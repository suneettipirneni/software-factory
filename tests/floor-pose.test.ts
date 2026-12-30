import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import { pose } from '../src/floor/portrait.ts'

function rig(id: number) {
  const bot = new Group()
  function part(name: string) {
    const node = new Group()
    node.name = name
    bot.add(node)
    return node
  }
  part('head')
  part('wave')
  const eyes = part('eyes')
  const mouth = part('mouth')
  const animate = pose(bot, id)
  return {
    eyes,
    mouth,
    frame(moving = true, paused = false, portrait = false) {
      animate(new Vector3(1, 2, 3), new Vector3(), portrait, moving, 0.1, 0, 3.6, paused)
    },
  }
}

test('crew blink independently, keep a separate smile and settle on reduced motion', () => {
  const a = rig(0),
    b = rig(1)
  a.frame()
  b.frame()
  assert.ok(a.eyes.scale.y < 0.1)
  assert.ok(b.eyes.scale.y > 0.99)
  assert.equal(a.mouth.scale.y, 1)
  for (let i = 0; i < 12; i++) a.frame(true, false, true)
  assert.ok(a.mouth.scale.x > 1)
  a.frame(false, true)
  assert.equal(a.mouth.scale.x, 1)
  assert.ok(a.mouth.scale.y < 1)
  a.frame(false)
  assert.equal(a.eyes.scale.y, 1)
  assert.equal(a.mouth.scale.y, 1)
})
