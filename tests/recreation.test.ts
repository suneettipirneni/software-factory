import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { recreation, equip } from '../src/floor/recreation.ts'

function operator() {
  const body = new Group()
  const arm = new Group()
  arm.name = 'wave'
  body.add(arm)
  body.scale.setScalar(1.04)
  return { body, arm, kit: equip(body) }
}

test('the rally crosses the net, bounces on the receiving side and hits alternating paddle faces', () => {
  const game = recreation()
  const ball = game.group.getObjectByName('rally-ball')!
  const players = [operator(), operator()]
  const interval = 0.72
  for (let i = 0; i < 16; i++) {
    const slot = i % 2
    const { body, kit, arm } = players[slot]
    const time = i * interval
    body.position.z = slot ? 2.06 : -2.06
    body.rotation.y = slot ? Math.PI : 0
    kit.update('rally', slot, time)
    game.update(time)
    const paddle = kit.group.children[0]
    const rubber = paddle.localToWorld(new Vector3(0, 0, 0.033 + 0.057 / 1.04))
    assert.ok(rubber.distanceTo(ball.position) < 1e-6)
    const glove = arm.localToWorld(new Vector3(0, -0.217, 0.026))
    assert.ok(glove.distanceTo(paddle.localToWorld(new Vector3(0, -0.259, 0))) < 1e-6)
    const bounce = time + 0.677 * interval
    game.update(bounce)
    assert.ok(Math.abs(ball.position.y - 0.057 - 0.8445) < 1e-6)
    assert.ok(ball.position.z * (slot ? -1 : 1) > 0)
    for (let step = 0; step < 100; step++) {
      game.update(time + (step * interval) / 100)
      const { x, y, z } = ball.position
      assert.ok(y - 0.057 >= 0.8445)
      assert.ok(Math.abs(x) < 0.928)
      if (Math.abs(z) < 0.07) assert.ok(y - 0.057 > 1.082)
    }
  }
  game.update(undefined)
  assert.equal(game.group.children[0].visible, true)
  assert.ok(ball.position.distanceTo(new Vector3(-0.183, 0.9015, 0.37)) < 1e-6)
})

test('inactive or invalid times park equipment and a sip raises the mug before lowering it', () => {
  const { kit, body } = operator()
  assert.equal(kit.group.parent, body)
  kit.update('rally', 2, 1)
  assert.equal(kit.group.visible, false)
  kit.update('coffee', 0, 0.85)
  const mug = kit.group.children[0].children[0]
  assert.ok(mug.position.y > 0.73 && mug.rotation.x < -0.3)
  kit.update('coffee', 0, 2.64)
  assert.ok(mug.position.y < 0.5 && mug.rotation.x === 0)
  kit.update('rally', 0, 1)
  assert.equal(mug.parent!.visible, false)
  kit.update('rally', 0, Number.NaN)
  assert.equal(kit.group.visible, false)
  kit.update(undefined, 0, 0)
  assert.equal(kit.group.visible, false)
})
