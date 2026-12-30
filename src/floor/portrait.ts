import { MathUtils, Vector3, type Group } from 'three'
import type { Zone } from './Floor'

export function position(stage: Zone, n = 0) {
  switch (stage) {
    case 'Queued':
      return new Vector3(-5.24, 0.28, 1.65)
    case 'Friction':
      return new Vector3(-3.83, 0, 4.14)
    case 'Planning':
      return new Vector3([0, -1.19, 1.19][n], 1.58, -2.61)
    case 'Testing':
      return new Vector3([5.94, 3.46, 4.69][n], 0.03, -2.17)
    case 'Review':
      return new Vector3([1.79, 5.52, 3.86][n], 0.045, [4.26, 4.38, 4.98][n])
    case 'Building':
      return new Vector3([-1.29, 0.64, 5.09][n], 0.03, 2.64)
  }
}

export function pose(bot: Group, id: number) {
  const head = bot.getObjectByName('head')!
  const hand = bot.getObjectByName('wave')!
  const eyes = bot.getObjectByName('eyes')!
  const mouth = bot.getObjectByName('mouth')!
  const offset = (id * 1.618) % 4.45
  let age = 0
  let blend = 0
  return (
    camera: Vector3,
    origin: Vector3,
    selected: boolean,
    moving: boolean,
    dt: number,
    yaw: number,
    time: number,
    paused: boolean,
  ) => {
    age = selected ? age + dt : 0
    blend = moving ? MathUtils.damp(blend, Number(selected), 6, dt) : Number(selected)
    const dx = camera.x - origin.x,
      dz = camera.z - origin.z
    const look = Math.atan2(dx, dz)
    const pitch = Math.atan2(camera.y - origin.y - 0.94, Math.hypot(dx, dz))
    const turn = look - bot.rotation.y
    const target = selected ? bot.rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) : yaw
    bot.rotation.y = moving ? MathUtils.damp(bot.rotation.y, target, 7, dt) : target
    const wave = moving
      ? MathUtils.smoothstep(age, 0.62, 1.02) * (1 - MathUtils.smoothstep(age, 1.94, 2.36))
      : 0
    const nod = moving ? Math.sin(MathUtils.smoothstep(age, 0.42, 1.1) * Math.PI) : 0
    head.rotation.x = MathUtils.lerp(-0.254, -pitch + nod * 0.17, blend)
    head.rotation.z = blend * (moving ? 0.045 * Math.sin(time * 1.8) - 0.11 * wave : -0.055)
    hand.rotation.z = 0.22 + wave * (1.86 + 0.28 * Math.sin(age * 14))
    hand.position.x = 0.335 + 0.093 * wave
    hand.rotation.x = -wave * 0.48
    hand.position.y = 0.477 + 0.12 * wave
    const blink = moving ? Math.exp(-(((((time + offset) % 4.45) - 3.6) / 0.081) ** 2)) : 0
    eyes.scale.y = (paused ? 0.48 : 1) * (1 - 0.91 * blink)
    mouth.scale.x = 1 + 0.24 * wave
    mouth.scale.y = paused ? 0.36 : 1 + 0.35 * wave
  }
}
