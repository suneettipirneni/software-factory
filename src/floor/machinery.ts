import { box, group, cyl, plate, light, pipe, contact, turned, type Parent } from './parts'
import { black, steel, trim, cyan } from './palette'
import { display, sign } from './stations'

const aluminum = 0x949fa8
const enamel = 0xe49230
const lamp = light(0xffdfab)

// Articulated pick head. Joint centers also define the length and angle of
// each casting, keeping the knuckles seated when the pose is adjusted.
export function manipulator(parent: Parent) {
  const base = group(parent, 2.844, 0, 1.564, -0.349)
  contact(base, 0, 0.021, 0, 1.85, 1.48, 0.98)
  turned(base, steel, 0, 0, 0, [
    [0.51, 0],
    [0.51, 0.09],
    [0.46, 0.14],
    [0.41, 0.15],
    [0.33, 0.41],
    [0.33, 0.48],
    [0, 0.48],
  ])
  cyl(base, black, 0, 0.44, 0, 0.356, 0.1)
  cyl(base, lamp, 0, 0.48, 0, 0.36, 0.025)
  cyl(base, enamel, 0, 0.561, 0, 0.346, 0.127, 0.303)
  const points = [
    [0, 0.758, 0.278],
    [-0.51, 1.776, 0.231],
    [0.304, 2.159, 0.179],
    [0.705, 1.797, 0.123],
  ]
  for (const [i, [x, y, r]] of points.entries()) {
    const hub = group(base, x, y)
    hub.rotation.x = Math.PI / 2
    cyl(hub, trim, 0, 0, 0, r, 0.478)
    cyl(hub, aluminum, 0, 0.241, 0, r * 0.77, 0.058)
    cyl(hub, black, 0, 0.278, 0, r * 0.606, 0.033)
    cyl(hub, i === 3 ? cyan : enamel, 0, 0.299, 0, r * 0.27, 0.015)
    if (!i) continue
    const [px, py] = points[i - 1]
    const arm = group(base, (x + px) / 2, (y + py) / 2)
    arm.rotation.z = Math.atan2(py - y, px - x)
    const length = Math.hypot(x - px, y - py)
    box(arm, enamel, 0, 0, 0, length, r * 1.76, 0.411, 0.064)
    box(arm, trim, 0, 0, 0.208, length - r * 2.34, 0.071, 0.017)
  }
  pipe(
    base,
    black,
    [
      [-0.15, 0.581, -0.1],
      [-0.6, 0.986, -0.15],
      [-0.809, 1.84, -0.15],
      [-0.59, 2.102, -0.15],
      [0.33, 2.371, -0.13],
      [0.67, 1.864, -0.13],
    ],
    0.049,
  )
  cyl(base, steel, 0.705, 1.65, 0, 0.102, 0.331)
  cyl(base, black, 0.705, 1.496, 0, 0.167, 0.073)
  for (const s of [-1, 1])
    box(base, aluminum, 0.705 + s * 0.126, 1.39, 0, 0.045, 0.18, 0.124).rotation.z = s * 0.26
}

// Built around a clear roller lane with a recessed, partially raised shutter.
export function freightBay(p: Parent) {
  plate(p, trim, 0, 0.974, -0.451, 2.408, 1.94, 1.607, 0.204)
  box(p, black, 0, 0.903, 0.365, 1.94, 1.786, 0.059)
  for (const side of [-1, 1]) {
    plate(p, steel, side * 1.037, 0.97, 0.807, 0.356, 1.929, 1.193, 0.153)
    box(p, black, side * 1.038, 0.899, 1.401, 0.183, 1.575, 0.05)
    box(p, lamp, side * 1.038, 1.176, 1.434, 0.048, 0.846, 0.019)
    for (let i = 0; i < 3; i++)
      box(p, enamel, side * 1.038, 0.219 + 0.177 * i, 1.445, 0.2, 0.072, 0.023).rotation.z =
        side * 0.34
    box(p, trim, side * 0.809, 0.149, 1.472, 0.103, 0.264, 1.675, 0.039)
    box(p, enamel, side * 0.809, 0.286, 1.47, 0.077, 0.035, 1.662)
  }
  for (let i = 0; i < 5; i++) box(p, steel, 0, 1.339 + i * 0.119, 1.178, 1.786, 0.104, 0.061)
  box(p, lamp, 0, 1.27, 1.179, 1.659, 0.033, 0.046)
  for (let i = 0; i < 12; i++)
    cyl(p, i % 2 ? steel : aluminum, 0, 0.123, 0.5 + i * 0.154, 0.069, 1.534).rotation.z =
      Math.PI / 2
  contact(p, 0, 0.024, 1.647, 2.577, 2.024)
  plate(p, steel, 0, 1.934, 0.225, 2.626, 0.221, 2.986, 0.36)
  plate(p, black, 0, 2.074, 0.189, 2.444, 0.119, 2.79, 0.298)
  box(p, lamp, 0, 1.811, 1.644, 1.764, 0.037, 0.096)
  sign(p, 'DISPATCH', 0, 1.932, 1.723, 1.123, 0.188)
  // Roof-mounted impeller with a concentric machined shroud.
  const fan = group(p, -0.265, 2.103, 0)
  cyl(fan, steel, 0, 0.1, 0, 0.847, 0.224)
  cyl(fan, black, 0, 0.223, 0, 0.734, 0.048)
  for (let i = 0; i < 10; i++) {
    const blade = group(fan, 0, 0.292, 0, (i * Math.PI) / 5)
    box(blade, steel, 0.385, 0, 0.11, 0.541, 0.045, 0.151).rotation.x = 0.45
  }
  turned(fan, aluminum, 0, 0, 0, [
    [0.858, 0.166],
    [0.844, 0.337],
    [0.802, 0.381],
    [0.756, 0.381],
    [0.727, 0.353],
    [0.727, 0.223],
  ])
  cyl(fan, trim, 0, 0.332, 0, 0.231, 0.123)
  cyl(fan, enamel, 0, 0.399, 0, 0.126, 0.021)
  for (let i = 0; i < 7; i++) box(p, steel, 0.856, 2.18, -0.72 + i * 0.217, 0.345, 0.113, 0.091)
  for (const x of [-0.801, 0.801]) box(p, aluminum, x, 2.141, 1.254, 0.462, 0.057, 0.092)
}

export function consoleBay(p: Parent, index: number) {
  plate(p, trim, 0, 0.072, 0, 2.286, 0.135, 1.247, 0.193)
  plate(p, black, 0, 0.384, -0.104, 2.059, 0.634, 0.917, 0.185)
  for (let i = 0; i < 14; i++) box(p, steel, -0.84 + i * 0.081, 0.404, 0.364, 0.039, 0.407, 0.064)
  box(p, steel, 0.591, 0.405, 0.361, 0.586, 0.389, 0.065, 0.031)
  box(p, lamp, 0.603, 0.502, 0.398, 0.406, 0.031, 0.017)
  plate(p, black, 0, 0.829, 0.244, 1.323, 0.013, 0.478, 0.074)
  const side = index === 2 ? -1 : 1
  const rack = group(p, side * 0.739, 0.826, -0.235, -side * 0.49)
  box(rack, steel, 0, 0.47, -0.091, 0.071, 0.94, 0.085)
  display(rack, 0, 0.527, 0, 0.571, 0.911, index !== 1)
  box(rack, lamp, 0, 1.015, 0, 0.407, 0.038, 0.069)
  box(p, steel, 0, 0.709, 0.542, 2.063, 0.093, 0.054)
  box(p, cyan, -0.643, 0.71, 0.573, 0.579, 0.025, 0.021)
}
