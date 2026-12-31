import { Group, MathUtils, type Vector3 } from 'three'
import { batch, box, cyl, group, oval } from './parts'
import { black, trim, steel } from './palette'
import { worker } from './crew'
import type { Department } from './departments'
import { pose } from './portrait'

// The seat pivots on its post. The wheels stay planted while the operator
// swivels away from the keyboard to greet a visitor.
function chair(rig: Group, swivel: Group, color: number) {
  const base = group(rig)
  cyl(base, steel, 0, 0.17, 0, 0.061, 0.22)
  for (let i = 0; i < 5; i++) {
    const foot = group(base, 0, 0, 0, (i * Math.PI * 2) / 5)
    box(foot, trim, 0, 0.086, 0.15, 0.044, 0.045, 0.32)
    oval(foot, black, 0, 0.043, 0.287, 0.07, 0.084, 0.084, [8, 5])
  }
  batch(base)
  const cushion = group(swivel)
  box(cushion, trim, 0, 0.25, -0.025, 0.62, 0.08, 0.47, 0.039)
  box(cushion, color, 0, 0.307, -0.025, 0.61, 0.083, 0.47, 0.039)
  box(cushion, black, 0, 0.458, -0.266, 0.13, 0.39, 0.057)
  box(cushion, trim, 0, 0.583, -0.242, 0.645, 0.32, 0.103, 0.047).rotation.x = -0.1
  box(cushion, color, 0, 0.614, -0.298, 0.42, 0.063, 0.02, 0.009)
  batch(cushion)
}

export function officeWorker(color: number, zone: Department) {
  const rig = new Group()
  const seat = group(rig)
  seat.name = 'seat'
  const swivel = group(seat)
  swivel.name = 'swivel'
  if (zone !== 'Review') chair(seat, swivel, color)
  const bot = worker(rig, color, 'Office')
  bot.name = 'operator'
  const contact = bot.children.find((child) => child.type === 'Mesh')
  if (contact) {
    contact.name = 'footprint'
    rig.add(contact)
    contact.visible = zone !== 'Review'
  }
  bot.scale.setScalar(0.76)
  bot.position.set(0, 0.277, 0.06)
  return rig
}

export function deskPose(rig: Group, seat: Group, seed: number, yaw: number, zone: Department) {
  const swivel = seat.getObjectByName('swivel')!
  const bot = rig.getObjectByName('operator') as Group
  const head = bot.getObjectByName('head')!
  const arms = [bot.getObjectByName('rest')!, bot.getObjectByName('wave')!]
  const greet = pose(bot, seed)
  const meeting = zone === 'Planning'
  const relaxed = zone === 'Review'
  const resting = relaxed || meeting
  const tilt = relaxed ? -0.11 : zone === 'Testing' ? 0.08 : 0.036
  let blend = 0
  swivel.rotation.y = yaw
  return (
    camera: Vector3,
    at: Vector3,
    chosen: boolean,
    motion: boolean,
    dt: number,
    time: number,
    working: boolean,
  ) => {
    const active = working && motion
    const target = chosen ? Math.atan2(camera.x - at.x, camera.z - at.z) : yaw
    const turn = target - swivel.rotation.y
    swivel.rotation.y +=
      Math.atan2(Math.sin(turn), Math.cos(turn)) * (motion ? 1 - Math.exp(-9 * dt) : 1)
    blend = motion ? MathUtils.damp(blend, Number(chosen), 10, dt) : Number(chosen)
    greet(camera, at, chosen, motion, dt, 0, time, false)
    rig.rotation.y = swivel.rotation.y
    bot.rotation.y = 0
    const idle = motion ? Math.sin(time * 1.42 + seed) : 0
    const watching = motion && resting ? Math.sin(0.62 * time + seed * 2.7) : 0
    bot.rotation.x = tilt * (1 - blend)
    head.rotation.x = MathUtils.lerp(
      (meeting ? -0.064 : 0.06) + 0.029 * idle,
      head.rotation.x,
      blend,
    )
    head.rotation.y = (watching * 0.29 + idle * 0.062) * (1 - blend)
    head.rotation.z += (1 - blend) * (Math.cos(seed) * 0.07 + 0.029 * idle)
    for (const [i, arm] of arms.entries()) {
      const side = i === 0 ? -1 : 1
      const gesture =
        meeting && i === seed % 2 && motion
          ? Math.max(0, Math.sin(1.22 * time + seed * 2.3)) ** 4
          : 0
      const rest = relaxed
        ? -0.58 + 0.12 * Math.sin(seed + i)
        : meeting
          ? -1.1 - 0.84 * gesture
          : -1.38
      const tap = active && !resting ? Math.sin(13 * time + i * 2.4 + seed) : 0
      arm.position.set(
        side * MathUtils.lerp(0.32, 0.335, blend),
        i === 0 ? 0.477 : arm.position.y,
        (1 - blend) * (relaxed ? 0.055 : 0.14),
      )
      arm.rotation.y = 0
      arm.scale.y = MathUtils.lerp(resting ? 1.15 : 1.53, 1, blend)
      arm.rotation.x = MathUtils.lerp(rest + 0.062 * tap, i === 0 ? 0 : arm.rotation.x, blend)
      arm.rotation.z = MathUtils.lerp(-side * 0.14, i === 0 ? -0.22 : arm.rotation.z, blend)
    }
  }
}
