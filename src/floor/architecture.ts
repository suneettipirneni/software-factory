import { box, plate, ring, turned, light, cyl, group, contact, pipe, type Parent } from './parts'
import { black, steel, trim, yellow, cyan } from './palette'
import { display, sign } from './stations'

const nickel = 0x727e8f
const warm = light(0xffdfaa)
function aerial(p: Parent) {
  const g = group(p, 1.36, 3.4, -0.53, -0.9)
  cyl(g, trim, 0, 0.027, 0, 0.286, 0.127, 0.21)
  cyl(g, nickel, 0, 0.206, 0, 0.068, 0.345)
  const dish = group(g, 0, 0.399)
  dish.rotation.x = 0.81
  turned(dish, nickel, 0, 0, 0, [
    [0, 0],
    [0.18, 0.013],
    [0.36, 0.06],
    [0.53, 0.158],
    [0.53, 0.185],
    [0.36, 0.104],
    [0.18, 0.053],
    [0, 0.046],
  ])
  ring(dish, steel, 0, 0.17, 0, 0.52, 0.028).rotation.x = Math.PI / 2
  for (let i = 0; i < 3; i++) {
    const spoke = group(dish, 0, 0, 0, (2 * Math.PI * i) / 3)
    pipe(
      spoke,
      trim,
      [
        [0.48, 0.159, 0],
        [0, 0.47, 0],
      ],
      0.016,
    )
  }
  cyl(dish, black, 0, 0.463, 0, 0.085, 0.138)
  cyl(dish, cyan, 0, 0.54, 0, 0.066, 0.034)
}
function stair(p: Parent, x: number) {
  const s = group(p, x, 0, 0)
  // An open steel stringer suspended under the floating stair treads.
  box(s, trim, 0, 0.657, 1.029, 0.38, 0.154, 2.8, 0.038).rotation.x = 0.56
  for (let i = 0; i < 10; i++) {
    const z = 2.14 - i * 0.239
    box(s, steel, 0, 0.075 + i * 0.148, z, 0.685, 0.084, 0.254, 0.032)
    if (i % 2 === 0) {
      cyl(s, nickel, 0.309 * Math.sign(x), 0.344 + i * 0.148, z, 0.024, 0.58)
      box(s, warm, 0, 0.078 + i * 0.148, z + 0.129, 0.397, 0.021, 0.017)
    }
  }
  const side = 0.309 * Math.sign(x)
  pipe(
    s,
    yellow,
    [
      [side, 0.47, 2.27],
      [side, 0.57, 2.263],
      [side, 0.664, 2.133],
      [side, 1.2, 1.25],
      [side, 1.89, 0.139],
      [side, 1.981, -0.031],
      [side, 1.98, -0.258],
    ],
    0.037,
  )
}
export function pavilion(parent: Parent) {
  const g = group(parent, 0, 0, -3.51)
  plate(g, black, 0, 0.67, 0, 4.57, 1.34, 2.77, 0.52)
  plate(g, steel, 0, 0.096, 0, 4.6, 0.134, 2.8, 0.52)
  for (const side of [-1, 1]) {
    const x = 1.49 * side
    box(g, trim, side * 0.405, 0.697, 1.382, 0.769, 1.37, 0.059, 0.027)
    box(g, nickel, side * 0.053, 0.644, 1.434, 0.042, 1.261, 0.036)
    box(g, warm, side * 0.41, 0.784, 1.423, 0.625, 0.043, 0.029)
    for (let j = -3; j <= 3; j++)
      box(g, steel, x + j * 0.148, 0.69, 1.39, 0.066, 1.034, 0.095, 0.031)
    stair(g, 2.7 * side)
  }
  // Floating balcony, inset front console and two wraparound rear pillars.
  plate(g, trim, 0, 1.363, 0.381, 4.69, 0.138, 3.784, 0.679)
  plate(g, light(0xa0afe4), 0, 1.431, 0.381, 4.691, 0.046, 3.784, 0.679)
  plate(g, steel, 0, 1.505, 0.381, 4.82, 0.118, 3.884, 0.718)
  sign(g, 'FACTORY', 0, 1.42, 2.337, 1.41, 0.314)
  plate(g, trim, 0, 2.381, -0.793, 4.49, 1.714, 1.513, 0.6)
  for (const side of [-1, 1]) {
    const x = side * 2.023
    plate(g, steel, x, 2.38, 0.251, 0.378, 1.703, 1.437, 0.186)
    cyl(g, warm, x, 2.37, 1.001, 0.034, 1.214)
    display(g, side * 1.042, 2.424, -0.022, 1.239, 0.862, side === 1)
  }
  contact(g, 0, 1.568, 1.461, 4.8, 1.43)
  plate(g, black, 0, 1.795, 1.686, 3.78, 0.441, 0.663, 0.328)
  plate(g, light(0x91c9fa), 0, 1.951, 1.685, 3.794, 0.04, 0.69, 0.339)
  plate(g, steel, 0, 2.048, 1.686, 3.888, 0.142, 0.767, 0.377)
  for (const side of [-1, 1]) {
    const console = group(g, side * 1.226, 2.146, 1.66, -side * 0.15)
    console.rotation.x = -0.22
    box(console, black, 0, 0, 0, 0.854, 0.062, 0.449, 0.024)
    for (let i = 0; i < 5; i++)
      box(console, i === 4 ? warm : cyan, -0.323 + 0.159 * i, 0.035, 0, 0.105, 0.014, 0.254)
  }
  // Rounded canopy with a continuous stepped reveal and a glazed clerestory.
  plate(g, black, 0, 3.185, -0.074, 5.024, 0.178, 3.19, 0.788)
  plate(g, warm, 0, 3.209, -0.074, 5.029, 0.065, 3.197, 0.79)
  plate(g, steel, 0, 3.321, -0.074, 5.125, 0.174, 3.289, 0.813)
  plate(g, trim, 0, 3.433, -0.088, 4.654, 0.087, 2.803, 0.697)
  plate(g, black, -0.49, 3.488, -0.132, 2.684, 0.092, 1.802, 0.33)
  for (let i = 0; i < 4; i++) {
    const panel = group(g, -1.424 + i * 0.619, 3.615, -0.132)
    panel.rotation.z = 0.251
    plate(panel, 0x355071, 0, 0, 0, 0.593, 0.068, 1.545, 0.105)
    for (let j = -2; j < 3; j++) box(panel, steel, 0, 0.042, j * 0.269, 0.526, 0.013, 0.022)
  }
  aerial(g)
  for (let i = 0; i < 6; i++) box(g, nickel, 1.09 + i * 0.126, 3.49, 0.679, 0.056, 0.027, 0.537)
}
export function stacks(parent: Parent) {
  const g = group(parent, -5.15, 0, -3.46)
  plate(g, trim, 0, 0.94, 0, 2.91, 1.866, 2.699, 0.564)
  plate(g, black, 0, 1.91, 0, 3.061, 0.169, 2.801, 0.579)
  plate(g, steel, 0, 2.05, 0, 3.02, 0.121, 2.809, 0.558)
  for (const side of [-1, 1]) {
    const x = 0.69 * side
    const tower = group(g, x, 2.091, -0.48)
    contact(tower, 0, 0.029, 0, 1.69, 1.6)
    turned(tower, steel, 0, 0, 0, [
      [0.578, 0],
      [0.574, 0.122],
      [0.518, 0.18],
      [0.472, 0.31],
      [0.378, 0.85],
      [0.325, 1.455],
      [0.347, 1.953],
      [0.404, 2.12],
      [0.399, 2.166],
      [0.298, 2.166],
      [0.27, 1.83],
      [0, 1.83],
    ])
    cyl(tower, black, 0, 1.84, 0, 0.273, 0.024)
    for (const [height, radius] of [
      [0.12, 0.57],
      [0.338, 0.477],
      [0.768, 0.407],
      [1.132, 0.361],
      [2.121, 0.392],
    ])
      ring(tower, nickel, 0, height, 0, radius, 0.033).rotation.x = Math.PI / 2
    for (const y of [1.41, 1.813]) cyl(tower, yellow, 0, y, 0, 0.354, 0.211)
    for (let j = 0; j < 8; j++) {
      const mount = group(tower, 0, 0, 0, (j * Math.PI) / 4)
      box(mount, trim, 0, 0.322, 0.506, 0.081, 0.364, 0.111, 0.031).rotation.x = -0.29
    }
    const fan = group(g, x, 0.947, 1.373)
    fan.rotation.x = Math.PI / 2
    cyl(fan, black, 0, 0, 0, 0.54, 0.082)
    ring(fan, nickel, 0, 0.048, 0, 0.494, 0.046).rotation.x = Math.PI / 2
    for (let j = 0; j < 7; j++) {
      const blade = group(fan, 0, 0.069, 0, (2 * Math.PI * j) / 7)
      box(blade, steel, 0.253, 0, 0, 0.316, 0.045, 0.128, 0.021).rotation.x = 0.194
    }
    cyl(fan, trim, 0, 0.09, 0, 0.168, 0.125)
    cyl(fan, yellow, 0, 0.156, 0, 0.076, 0.019)
    box(g, warm, x, 1.662, 1.333, 0.746, 0.058, 0.074, 0.023)
    pipe(
      g,
      nickel,
      [
        [x, 2.4, -0.128],
        [x, 2.406, 0.436],
        [x, 2.344, 0.836],
        [x, 2.14, 0.957],
        [x, 1.84, 0.96],
      ],
      0.116,
    )
  }
  for (let i = 0; i < 3; i++)
    pipe(
      g,
      i === 2 ? yellow : steel,
      [
        [0.91, 0.491 + i * 0.407, 1.1],
        [1.395, 0.491 + i * 0.407, 0.991],
        [1.493, 0.491 + i * 0.407, 0.352],
        [1.493, 0.491 + i * 0.407, -0.674],
        [1.324, 0.491 + i * 0.407, -0.966],
      ],
      0.076,
    )
}
