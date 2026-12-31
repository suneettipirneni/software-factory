import { center } from './departments'
import { batch, box, cyl, group, light, oval, pipe, plate, ring, type Parent } from './parts'
import { black, trim, white } from './palette'

const walnut = 0x844731
const cream = 0xffe3b2
const coral = 0xe85f4d
const teal = 0x328782
const gold = 0xffb636

function notebook(parent: Parent, x: number, z: number, angle: number, sticker: number) {
  const laptop = group(parent, x, 0, z, angle)
  box(laptop, 0xc6cddb, 0, 0.017, 0, 0.523, 0.034, 0.339, 0.016)
  box(laptop, trim, 0, 0.036, -0.05, 0.462, 0.008, 0.178)
  for (let j = 0; j < 3; j++) box(laptop, 0x6a7286, 0, 0.042, j * 0.05 - 0.101, 0.425, 0.005, 0.018)
  box(laptop, 0x8e97a8, 0, 0.036, 0.095, 0.156, 0.007, 0.072)
  const lid = group(laptop, 0, 0.035, -0.163)
  lid.rotation.x = -0.31
  box(lid, 0xb5becd, 0, 0.166, 0, 0.522, 0.332, 0.028, 0.013)
  box(lid, light(0x13243e), 0, 0.166, 0.015, 0.489, 0.302, 0.009)
  for (let j = 0; j < 5; j++) {
    const w = [0.253, 0.133, 0.222, 0.313, 0.166][j]
    box(
      lid,
      light(j % 2 ? 0x83c2f4 : sticker),
      -0.183 + w / 2,
      0.265 - 0.047 * j,
      0.023,
      w,
      0.018,
      0.005,
    )
  }
  box(lid, sticker, 0.131, 0.221, -0.016, 0.132, 0.082, 0.006).rotation.z = 0.18
  box(lid, cream, 0.07, 0.162, -0.017, 0.048, 0.048, 0.006).rotation.z = -0.36
}

function mug(parent: Parent, x: number, z: number, color: number) {
  cyl(parent, color, x, 0.086, z, 0.081, 0.172, 0.087)
  cyl(parent, 0x44251a, x, 0.173, z, 0.071, 0.004)
  ring(parent, color, x + 0.087, 0.097, z, 0.043, 0.012)
}

function draft(parent: Parent, x: number, z: number, angle: number) {
  const p = group(parent, x, 0.007, z, angle)
  box(p, 0xdaceb5, 0.029, 0, -0.046, 0.48, 0.009, 0.349).rotation.y = 0.18
  box(p, white, 0, 0.01, 0, 0.489, 0.009, 0.35)
  for (let i = 0; i < 3; i++) {
    box(p, 0x858caa, 0.119, 0.018, i * 0.061 - 0.061, 0.142, 0.005, 0.016)
  }
  box(p, 0x658ba1, -0.101, 0.018, 0, 0.193, 0.005, 0.207)
  box(p, 0xd2e2db, -0.101, 0.021, 0.017, 0.166, 0.004, 0.146)
  box(p, gold, 0.136, 0.024, 0.136, 0.097, 0.008, 0.105).rotation.y = 0.15
  box(p, 0xd95236, -0.289, 0.025, 0, 0.029, 0.028, 0.32).rotation.y = -0.18
}

function pizza(parent: Parent) {
  const tray = group(parent, 0.494, 0.022, -0.049, -0.179)
  box(tray, 0xb47a47, 0, 0, 0, 0.742, 0.041, 0.742)
  for (const side of [-1, 1]) {
    box(tray, 0xd7a36c, side * 0.358, 0.043, 0, 0.022, 0.084, 0.742)
    box(tray, 0xd7a36c, 0, 0.043, side * 0.358, 0.712, 0.084, 0.022)
  }
  cyl(tray, 0xc36528, 0, 0.056, 0, 0.331, 0.069)
  cyl(tray, 0xffb936, 0, 0.093, 0, 0.298, 0.021)
  for (let i = 0; i < 8; i++) {
    const slice = group(tray, 0, 0, 0, (i * Math.PI) / 4)
    box(slice, 0x9d4a1b, 0, 0.106, 0.162, 0.008, 0.008, 0.316)
    cyl(slice, 0xcf2d19, 0.086, 0.112, 0.208, 0.047, 0.014)
    if (i % 2) cyl(slice, 0xbf251e, 0.049, 0.111, 0.102, 0.036, 0.013)
  }
}

export function planning(body: Parent) {
  const room = group(body, ...center('Planning'))
  const table = group(room, 0, 0, 0.23)
  for (const x of [-1.01, 1.01]) {
    cyl(table, walnut, x, 0.221, 0, 0.309, 0.44, 0.235)
    cyl(table, trim, x, 0.017, 0, 0.33, 0.034)
  }
  plate(table, walnut, 0, 0.44, 0, 3.641, 0.073, 1.57, 0.747)
  plate(table, 0xe1ad73, 0, 0.501, 0, 3.708, 0.078, 1.626, 0.77)
  const top = group(table, 0, 0.54, 0)
  notebook(top, -1.137, -0.407, Math.PI - 0.133, 0x87ebc6)
  notebook(top, -0.185, 0.523, 0.04, 0xc289fa)
  notebook(top, 1.208, 0.421, 0.208, 0xff957b)
  draft(top, -0.301, -0.487, 0.135)
  draft(top, -1.153, 0.407, -0.22)
  draft(top, 1.213, -0.339, -0.184)
  mug(top, -1.597, 0.038, teal)
  mug(top, 0.577, 0.573, coral)
  mug(top, 0.962, -0.536, cream)
  for (let i = 0; i < 5; i++) {
    box(
      top,
      [gold, coral, teal][i % 3],
      -0.917 + 0.147 * i,
      0.018,
      (i % 2) * 0.12 - 0.067,
      0.12,
      0.035,
      0.127,
    ).rotation.y = 0.157 * i
  }
  pizza(top)
}

const upholstery = 0xc35646
const base = 0x953b3d

// Seat tops are flush at y=.32. The backs sit outside the swivel space.
function sofa(room: Parent, x: number, z: number, count: number, angle: number) {
  const p = group(room, x, 0, z, angle)
  const length = count * 1.17
  const middle = (length - 1.17) / 2
  box(p, walnut, middle, 0.071, 0, length - 0.182, 0.142, 0.752, 0.053)
  box(p, base, middle, 0.162, 0, length, 0.167, 0.962, 0.076)
  box(p, base, middle, 0.465, -0.414, length, 0.698, 0.238, 0.094)
  for (let i = 0; i < count; i++) {
    const px = i * 1.17
    box(p, 0xdc7458, px, 0.241, 0.046, 1.16, 0.158, 0.873, 0.076)
    box(
      p,
      i % 2 ? upholstery : 0xcf604d,
      px,
      0.583,
      -0.352,
      1.161,
      0.588,
      0.238,
      0.118,
    ).rotation.x = -0.172
  }
  const end = angle ? -0.548 : (count - 1) * 1.17 + 0.548
  box(p, upholstery, end, 0.371, 0.021, 0.193, 0.5, 0.941, 0.092)
}

// Leather piping at the edges and a woven band around each ottoman.
function pouf(room: Parent, x: number, z: number, color: number) {
  const p = group(room, x, 0, z)
  cyl(p, walnut, 0, 0.029, 0, 0.324, 0.056)
  cyl(p, color, 0, 0.151, 0, 0.423, 0.232, 0.448)
  cyl(p, cream, 0, 0.233, 0, 0.449, 0.023)
  cyl(p, color, 0, 0.272, 0, 0.451, 0.075, 0.434)
  oval(p, color, 0, 0.295, 0, 0.87, 0.05, 0.87, [20, 6])
}

function corner(room: Parent) {
  const p = group(room, -2.151, 0, -1.386)
  box(p, base, 0, 0.18, 0, 0.999, 0.278, 1.162, 0.099)
  box(p, upholstery, 0, 0.524, -0.449, 0.977, 0.617, 0.218, 0.095)
  box(p, upholstery, -0.38, 0.524, 0.061, 0.22, 0.617, 1.146, 0.098)
  for (let i = 0; i < 2; i++) {
    const pillow = group(p, i * 0.291 - 0.154, 0.544, i * 0.247 - 0.091, i * 0.441 + 0.187)
    pillow.rotation.z = i ? 0.262 : -0.216
    pillow.rotation.x = -0.313
    box(pillow, i ? gold : teal, 0, 0, 0, 0.494, 0.481, 0.237, 0.115)
    oval(pillow, i ? 0xd88226 : 0x146866, 0, 0, 0.119, 0.059, 0.059, 0.029, [6, 4])
  }
}

function throwBlanket(room: Parent) {
  const p = group(room, -2.17, 0, 1.572)
  box(p, 0x337d88, 0, 0.637, 0, 0.582, 0.048, 0.226, 0.022)
  box(p, 0x337d88, 0, 0.382, 0.113, 0.582, 0.534, 0.043, 0.021)
  for (const x of [-0.233, 0.217]) {
    box(p, cream, x, 0.38, 0.136, 0.028, 0.508, 0.009)
    box(p, cream, x, 0.663, 0, 0.028, 0.007, 0.218)
  }
  for (let i = 0; i < 9; i++) box(p, cream, i * 0.062 - 0.25, 0.092, 0.118, 0.025, 0.057, 0.022)
}

function coffeeTable(room: Parent) {
  const p = group(room, 0.11, 0, 0.065, -0.105)
  // Offset overlapping pebble tables, high enough for the laptop lids to clear.
  for (const x of [-0.62, 0.639]) {
    cyl(p, walnut, x, 0.183, 0, 0.269, 0.366, 0.196)
    const top = cyl(p, x < 0 ? 0xd78956 : 0xffca89, x, x < 0 ? 0.383 : 0.421, 0, 0.774, 0.073)
    top.scale.z = x < 0 ? 0.863 : 0.808
  }
  notebook(group(p, 0, 0.42, 0), -0.734, 0.216, -0.116, 0x8febc3)
  notebook(group(p, 0, 0.458, 0), 0.702, -0.235, Math.PI + 0.106, 0xf7b257)
  mug(group(p, 0, 0.458, 0), 0.511, 0.309, teal)
  mug(group(p, 0, 0.42, 0), -0.356, -0.247, cream)
  const sketch = group(p, 0.979, 0.46, 0.22, 0.281)
  box(sketch, 0xd34445, 0, 0.029, 0, 0.254, 0.054, 0.358)
  box(sketch, cream, 0, 0.058, 0, 0.227, 0.014, 0.314)
  box(sketch, teal, 0, 0.07, 0, 0.253, 0.013, 0.354)
  box(sketch, 0xfcc760, 0, 0.079, -0.083, 0.125, 0.009, 0.031)
}

function readingLight(room: Parent) {
  const p = group(room, 2.977, 0, -1.325)
  cyl(p, trim, 0, 0.038, 0, 0.25, 0.076, 0.232)
  cyl(p, 0xb88340, 0, 0.85, 0, 0.036, 1.692)
  cyl(p, light(0xffcb78), 0, 1.659, 0, 0.386, 0.496, 0.252)
  for (let i = 0; i < 18; i++) {
    const rib = group(p, 0, 1.659, 0, (i * Math.PI) / 9)
    box(rib, 0xdda56a, 0, 0, 0.319, 0.018, 0.508, 0.014).rotation.x = -0.266
  }
  cyl(p, 0xbc824b, 0, 1.919, 0, 0.251, 0.028)
  oval(p, light(0xffefb7), 0, 1.406, 0, 0.4, 0.176, 0.4, [12, 6])
}

function endTable(room: Parent) {
  const p = group(room, 2.588, 0, -0.236, -0.06)
  cyl(p, walnut, 0, 0.197, 0, 0.141, 0.392, 0.084)
  cyl(p, cream, 0, 0.409, 0, 0.437, 0.061)
  for (let i = 0; i < 3; i++) {
    const book = group(p, -0.141, 0.475 + 0.073 * i, 0.039, 0.251 * i)
    box(book, [teal, coral, gold][i], 0, 0, 0, 0.28, 0.071, 0.337)
    box(book, cream, 0, 0, 0.17, 0.253, 0.043, 0.007)
  }
  cyl(p, 0xde714e, 0.175, 0.551, -0.07, 0.104, 0.221, 0.139)
  for (let i = 0; i < 8; i++) {
    const spray = group(p, 0.175, 0.66, -0.07, i * 2.4)
    spray.rotation.z = 0.2 + 0.135 * i
    oval(spray, i % 2 ? 0x4b9f66 : 0x879f35, 0, 0.125, 0, 0.057, 0.324, 0.118, [8, 5])
  }
}

export function sleepingCat(body: Parent) {
  const room = group(body, ...center('Review'))
  const p = group(room, 2.324, 0, 0.773, -0.281)
  oval(p, 0x36717e, 0, 0.115, 0, 1.112, 0.223, 0.901)
  oval(p, 0xe79a55, 0.044, 0.278, 0, 0.794, 0.327, 0.553, [14, 9])
  pipe(
    p,
    0xae5c37,
    [
      [0.33, 0.312, -0.124],
      [0.424, 0.269, 0.024],
      [0.341, 0.264, 0.209],
      [0.095, 0.238, 0.293],
      [-0.091, 0.243, 0.264],
    ],
    0.067,
  )
  const face = group(p, -0.191, 0.339, 0.109, 0.43)
  for (const s of [-1, 1]) {
    const ear = cyl(face, 0xde8845, s * 0.108, 0.134, -0.022, 0.082, 0.163, 0.012)
    ear.rotation.z = -s * 0.201
    oval(face, cream, s * 0.095, -0.098, 0.148, 0.127, 0.074, 0.109, [8, 5])
    box(face, black, s * 0.064, 0.009, 0.139, 0.064, 0.014, 0.022).rotation.z = 0.09 * s
  }
  oval(face, 0xf1a763, 0, 0, 0, 0.377, 0.307, 0.291, [14, 8])
  oval(face, 0x65312b, 0, -0.027, 0.152, 0.044, 0.026, 0.024, [8, 4])
  for (let i = 0; i < 3; i++)
    oval(p, 0xc6793b, 0.03 + 0.102 * i, 0.419, 0, 0.051, 0.041, 0.222, [8, 4])
  batch(p)
  return (time: number) => {
    p.scale.y = 1 + 0.027 * Math.sin(time * 1.88)
  }
}

export function lounge(body: Parent) {
  const room = group(body, ...center('Review'))
  sofa(room, -1.45, -1.38, 4, 0)
  sofa(room, -2.15, 0.96, 2, Math.PI / 2)
  corner(room)
  throwBlanket(room)
  pouf(room, -0.73, 1.58, 0x3c8584)
  pouf(room, 0.97, 1.58, 0xe29532)
  coffeeTable(room)
  readingLight(room)
  endTable(room)
}
