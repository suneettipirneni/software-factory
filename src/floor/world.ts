import { steam } from './studio'
import { chassis, cooling } from './structure'
import { desk, conference, feedback } from './furniture'
import { freightBay, manipulator } from './machinery'
import { pavilion, stacks } from './architecture'
import { deck, cladding, parcels } from './finishes'
import { lightingDetails } from './environment'
import * as T from 'three'
import { box, cyl, oval, group, batchSteps, light, texture } from './parts'
import { steel, black, trim, white, yellow, oak, type Skin } from './palette'
import { lift, worker } from './crew'
import { depot, lead, checks, sign, stripes, plant } from './stations'
export type { Skin } from './palette'
export function* world(scene: T.Scene, skin: Skin) {
  const body = group(scene)
  const wall = { Factory: 0x1c1f2c, Kitchen: 0x19695a, Studio: 0x8c2130, Office: 0x665043 }[skin]
  box(body, black, 0, -0.39, 0, 14, 0.696, 10.96, 0.33)
  box(body, steel, 0, -0.124, 0, 13.926, 0.15, 10.91, 0.068)
  const wood = skin === 'Office' || skin === 'Studio'
  deck(body, wood, skin === 'Factory')
  yield
  for (const z of [-1.42, 0.42, 2.709]) {
    box(body, yellow, 0, 0.011, z, 12.708, 0.012, 0.051)
    for (let i = -5; i < 6; i++) box(body, white, i * 1.1, 0.015, z + 0.064, 0.518, 0.01, 0.03)
  }
  for (const x of [-3.648, 3.281])
    for (let j = 0; j < 6; j++) box(body, white, x, 0.015, -1.236 + j * 0.276, 0.766, 0.015, 0.122)
  for (const x of [-6.56, -1, 1.165, 6.56]) {
    box(body, trim, x, 0.284, 5, 0.133, 0.556, 0.14)
    box(body, light(0xffd38b), x, 0.49, 5, 0.128, 0.286, 0.154)
  }
  // Recess the strip between the two bevels of the base.
  for (const side of [-1, 1]) {
    box(body, light(0xcdb695), 0, -0.3, side * 5.483, 12.96, 0.026, 0.012)
    box(body, light(0xcdb695), side * 7.004, -0.3, 0, 0.012, 0.026, 9.94)
  }
  lightingDetails(body)
  yield
  if (skin === 'Factory') {
    chassis(body)
    yield
    pavilion(body)
    yield
    stacks(body)
    yield
  } else {
    depot(body, skin)
    lead(body, skin, wall)
    cladding(body, -3.68, 1, -3.46, 2.38, 1.36, 0xffc264)
  }
  checks(body, skin)
  if (skin === 'Factory') cooling(body)
  yield
  const dock = group(body, -5.24, 0, 1.415)
  if (skin === 'Factory') {
    freightBay(dock)
    yield
    manipulator(body)
  } else {
    box(dock, wall, 0, 1, 0, 2.44, 2, 2.52, 0.07)
    box(dock, steel, 0, 2, 0, 2.535, 0.145, 2.632, 0.061)
    for (let i = 0; i < 8; i++) box(dock, trim, 0, 2.083, -0.832 + i * 0.225, 2.27, 0.046, 0.123)
    box(dock, light(0xffcd8d), 0, 1.61, 1.344, 1.63, 0.057, 0.05)
    box(dock, black, 0, 0.822, 1.275, 1.701, 1.608, 0.053)
  }
  parcels(dock, skin === 'Factory')
  yield
  cladding(dock, 1.22, 1, 0, 1.9, 1.48, 0xffc264)
  stripes(dock, 0, 2.08, 2.23)
  if (skin !== 'Factory')
    sign(
      dock,
      skin === 'Kitchen'
        ? 'PANTRY'
        : skin === 'Office'
          ? 'MAIL'
          : skin === 'Studio'
            ? 'STAGE'
            : 'DOCK',
      0,
      1.774,
      1.28,
      1.15,
      0.237,
    )
  for (const [i, x] of [-1.45, 1.054, 5.08].entries()) {
    desk(body, x, 1.62, skin === 'Factory' ? i : undefined)
    yield
    stripes(body, x, 2.315, 2.214)
  }
  box(body, skin === 'Factory' ? 0x303544 : oak, 4, -0.021, 4.088, 5.387, 0.089, 2.48, 0.05)
  conference(body, skin === 'Factory')
  yield
  const planters = group(scene)
  planters.name = 'front-planters'
  for (const x of [-6.375, -1.817, 0.402, 6.31]) plant(planters, x, 4.494)
  yield* batchSteps(planters)
  feedback(body, skin === 'Factory')
  if (skin === 'Studio') {
    for (let i = -22; i <= 22; i++)
      cyl(body, i % 2 ? 0x801327 : 0xb42b34, i * 0.295, 2, -5.21, 0.189, 4.7)
    for (let j = 0; j < 3; j++)
      cyl(body, yellow, -1 + j, 3.729, -1, 0.248, 0.052).rotation.x = Math.PI / 2
  }
  if (skin === 'Office') {
    box(body, 0xb59166, 0, 2, -5.264, 13, 4, 0.21)
    for (let i = 0; i < 12; i++)
      box(body, white, -4.89, 1.424 + i * 0.2, -5.137, 2.841, 0.153, 0.08)
    sign(body, 'HEAD OFFICE', 0, 3.77, -5.132, 3, 0.43)
  }
  if (skin === 'Kitchen') {
    for (const x of [-1.45, 1.054, 5.08]) {
      box(body, white, x, 0.998, 1.747, 1.27, 0.039, 0.537)
      for (let i = 0; i < 3; i++)
        oval(body, 0xde5421, x - 0.394 + i * 0.365, 1.098, 1.726, 0.283, 0.186, 0.279)
    }
  }
  yield
  yield* batchSteps(body)
  yield
  const leader = worker(scene, 0x38b671, skin)
  leader.name = 'standby-lead'
  leader.position.set(0, 1.58, -2.72)
  const truck = lift(scene)
  truck.rotation.y = -1.59
  truck.scale.setScalar(0.795)
  const smoke: T.Sprite[] = []
  if (skin === 'Factory' || skin === 'Kitchen') {
    const map = texture(96, 96, (c) => {
      const g = c.createRadialGradient(48, 48, 4, 48, 48, 48)
      g.addColorStop(0, '#ffffff')
      g.addColorStop(1, '#ffffff00')
      c.fillStyle = g
      c.fillRect(0, 0, 96, 96)
    })
    for (let i = 0; i < 14; i++) {
      const puff = new T.Sprite(
        new T.SpriteMaterial({ map, transparent: true, depthWrite: false, color: 0xcad0d9 }),
      )
      scene.add(puff)
      smoke.push(puff)
    }
  }
  const drifts = smoke.map((puff, i) => steam(puff.material, i))
  return (time: number) => {
    leader.rotation.y = 0.33 * Math.sin(time)
    truck.position.set(3.87 + 1.09 * Math.sin(time * 0.453), 0, -0.556)
    smoke.forEach((s, i) => {
      drifts[i].value = time * 0.37 + i
      const t = (time * 0.47 + i * 0.147) % 1
      s.position.set(-5.84 + (i % 2) * 1.38 + t * 0.48, 4.23 + t * 1.78, -3.932)
      s.scale.setScalar(0.55 + t * 0.96)
      s.material.opacity = 0.245 * (1 - t)
    })
  }
}
