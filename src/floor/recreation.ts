import { Group, MathUtils, MeshBasicMaterial, Vector3 } from 'three'
import { pong } from './officeRoutes.ts'
import { batch, box, cyl, group, light, oval, ring } from './parts.ts'

const standing = 1.04
const interval = 0.72
const radius = 0.057
const bounceY = 0.8445 + radius
const strikeY = 1.083
const paddleZ = 0.294
const rubber = 0.033
const strikeZ = 2.06 - (paddleZ + rubber) * standing - radius
const bounceAt = 0.677

// Vary the width of successive forehands. Both the racket and ball sample
// the same endpoint on each hit, even if the renderer skips the hit frame.
function reach(hit: number) {
  return 0.618 + 0.047 * Math.sin(hit * 1.735)
}

function bat(parent: Group, face: number) {
  const p = group(parent)
  box(p, 0xb56b3a, 0, -0.235, 0, 0.083, 0.246, 0.047, 0.019)
  box(p, 0x242738, 0, -0.255, 0, 0.087, 0.158, 0.051, 0.018)
  box(p, 0xf7c679, 0, -0.327, 0, 0.091, 0.018, 0.055)
  const core = cyl(p, 0xedb375, 0, 0, 0, 0.158, 0.044)
  core.rotation.x = Math.PI / 2
  core.scale.z = 1.106
  for (const side of [-1, 1]) {
    const pad = cyl(p, side === 1 ? face : 0x222534, 0, 0, side * 0.027, 0.154, 0.012)
    pad.rotation.x = Math.PI / 2
    pad.scale.z = 1.1
  }
  batch(p)
  return p
}

export function recreation() {
  const root = new Group()
  root.position.set(pong.x, 0, pong.z)
  root.rotation.y = pong.yaw
  const parked = group(root)
  for (const side of [-1, 1]) {
    const p = bat(parked, side === 1 ? 0xfb5040 : 0x138baf)
    p.position.set(0.42 * side, 0.878, 1.074 * side)
    p.rotation.set(-Math.PI / 2, 0, side === 1 ? 0.57 : Math.PI - 0.52)
  }
  const ball = oval(
    root,
    light(0xfff4ac),
    -0.183,
    bounceY,
    0.37,
    radius * 2,
    radius * 2,
    radius * 2,
    [14, 10],
  )
  ball.name = 'rally-ball'
  ball.castShadow = false
  const shadow = oval(
    root,
    new MeshBasicMaterial({ color: 0x00112a, transparent: true, opacity: 0.32, depthWrite: false }),
    0,
    0.846,
    0,
    0.15,
    0.002,
    0.15,
    [10, 4],
  )
  shadow.castShadow = false
  shadow.visible = false
  return {
    group: root,
    update(seconds: number | undefined) {
      const playing = seconds !== undefined && Number.isFinite(seconds) && seconds >= 0
      parked.visible = !playing
      shadow.visible = playing
      if (!playing) {
        ball.position.set(-0.183, bounceY, 0.37)
        return
      }
      const count = seconds / interval
      const hit = Math.floor(count)
      const f = count - hit
      const direction = hit % 2 ? -1 : 1
      const incoming = f < bounceAt
      const duration = incoming ? bounceAt : 1 - bounceAt
      const t = incoming ? f / duration : (f - bounceAt) / duration
      // Two constant-gravity arcs meet at the tabletop. The shorter rebound
      // loses vertical speed. Horizontal velocity is continuous until the bat.
      const y =
        MathUtils.lerp(incoming ? strikeY : bounceY, incoming ? bounceY : strikeY, t) +
        4.905 * (duration * interval) ** 2 * t * (1 - t)
      const x = direction * standing * MathUtils.lerp(reach(hit), -reach(hit + 1), f)
      const z = direction * strikeZ * (2 * f - 1)
      ball.position.set(x, y, z)
      shadow.position.set(x, 0.846, z)
      shadow.material.opacity = 0.38 - 0.29 * (y - bounceY)
    },
  }
}

function coffee(parent: Group) {
  const cup = group(parent)
  cyl(cup, 0xb13716, 0, 0, 0, 0.108, 0.216, 0.126)
  cyl(cup, 0xffebc2, 0, 0.106, 0, 0.128, 0.024)
  cyl(cup, 0x5c2815, 0, 0.119, 0, 0.113, 0.005)
  ring(cup, 0xffda99, 0.123, 0.005, 0, 0.069, 0.019)
  box(cup, 0xffdeb0, 0, 0.002, 0.116, 0.076, 0.075, 0.009).rotation.z = 0.25
  batch(cup)
  const vapor = Array.from({ length: 3 }, () => {
    const material = new MeshBasicMaterial({
      color: 0xfff4e6,
      transparent: true,
      depthWrite: false,
    })
    const puff = oval(parent, material, 0, 0, 0, 0.069, 0.138, 0.066, [8, 5])
    puff.castShadow = false
    return { puff, material }
  })
  return { cup, vapor, carrier: parent }
}

type Activity = 'coffee' | 'rally' | undefined
export function equip(bot: Group) {
  const arm = bot.getObjectByName('wave')!
  const root = group(bot)
  root.visible = false
  // Keep idle workers free of extra geometry. Props live with the operator.
  let racket: Group | undefined
  let drink: ReturnType<typeof coffee> | undefined
  const hand = new Vector3()
  const from = new Vector3()
  const to = new Vector3()

  // Solve from the shoulder to the center of the glove in the worker rig.
  // Only the telescoping arm stretches; the equipment keeps its dimensions.
  function grip(prop: Group, x: number, y: number, z: number) {
    hand.set(x, y, z).applyQuaternion(prop.quaternion).add(prop.position)
    arm.position.set(0.364, 0.49, 0.035).lerp(hand, 0.25)
    to.copy(hand).sub(arm.position)
    const length = Math.sqrt(to.lengthSq() - 0.026 ** 2)
    arm.scale.set(1, length / 0.217, 1)
    arm.quaternion.setFromUnitVectors(from.set(0, -length, 0.026).normalize(), to.normalize())
  }

  return {
    group: root,
    update(activity: Activity, slot: number, seconds: number) {
      root.visible =
        activity !== undefined &&
        Number.isFinite(seconds) &&
        seconds >= 0 &&
        (activity === 'coffee' || slot === 0 || slot === 1)
      if (!root.visible) return
      if (racket) racket.visible = activity === 'rally'
      if (drink) drink.carrier.visible = activity === 'coffee'
      if (activity === 'rally') {
        racket ??= bat(root, slot === 0 ? 0x138baf : 0xf7493f)
        const beat = seconds / interval
        const hit = slot + 2 * Math.round((beat - slot) / 2)
        const phase = Math.PI * (beat - hit)
        const swing = Math.sin(phase)
        const ready = (1 + Math.cos(phase)) / 2
        // Recover out to the side. At phase zero the face is square to the ball.
        racket.position.set(
          MathUtils.lerp(0.694, reach(hit), ready) - 0.054 * swing,
          strikeY / standing - 0.36 * (1 - ready) + 0.088 * swing,
          paddleZ + 0.086 * swing - 0.133 * (1 - ready),
        )
        racket.rotation.set(0.16 * swing, 0.31 * swing, -0.248 - 0.27 * (1 - ready))
        grip(racket, 0, -0.259, 0)
      } else if (activity === 'coffee') {
        drink ??= coffee(group(root))
        const { cup, vapor } = drink
        const sip = MathUtils.smoothstep(Math.sin(seconds * 1.79), -0.34, 0.84)
        cup.position.set(0.347 - 0.226 * sip, 0.446 + 0.304 * sip, 0.374 + 0.139 * sip)
        cup.rotation.x = -0.413 * sip
        grip(cup, 0.172, 0, 0)
        for (const [i, { puff, material }] of vapor.entries()) {
          const age = (seconds * 0.93 + i / 3) % 1
          puff.position.copy(cup.position)
          puff.position.x += 0.053 * Math.sin(age * 6 + seconds)
          puff.position.y += 0.165 + age * 0.351
          puff.position.z += age * 0.059
          puff.scale.setScalar(0.53 + age * 0.75)
          material.opacity = 0.37 * Math.sin(Math.PI * age)
        }
      }
    },
  }
}
