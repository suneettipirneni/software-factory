import { box, cyl, group, light, oval, pipe, plate, type Parent } from './parts'
import { trim, black, white } from './palette'

const jade = 0x40877d
const thyme = 0x81baa0
const oat = 0xffebc6
const peach = 0xf48555
const brass = 0xd8994b
const walnut = 0x854a30
const honey = 0xca8650

function cup(parent: Parent, color: number, x: number, z: number, full = false) {
  const p = group(parent, x, 0, z)
  cyl(p, color, 0, 0.071, 0, 0.063, 0.142, 0.078)
  cyl(p, full ? 0x49221b : 0x99785e, 0, 0.142, 0, 0.066, 0.003)
  oval(p, color, 0.079, 0.074, 0, 0.084, 0.087, 0.026, [8, 5])
}

function basil(parent: Parent, x: number, z: number) {
  const p = group(parent, x, 0, z)
  cyl(p, 0xbb553d, 0, 0.119, 0, 0.107, 0.239, 0.147)
  cyl(p, 0xd46b44, 0, 0.214, 0, 0.161, 0.045)
  for (let i = 0; i < 9; i++) {
    const stalk = group(p, 0, 0.221, 0, i * 2.4)
    stalk.rotation.z = i * 0.151 + 0.15
    oval(stalk, [0x338057, 0x65a23c, 0x9eb946][i % 3], 0, 0.139, 0, 0.063, 0.352, 0.16, [8, 5])
  }
}

function fridge(parent: Parent) {
  const p = group(parent, -0.96, 0, 0.492)
  box(p, trim, 0, 0.083, 0, 0.71, 0.165, 0.693)
  box(p, jade, 0, 1.008, -0.065, 0.802, 1.866, 0.704, 0.101)
  box(p, thyme, 0, 0.746, 0.307, 0.803, 1.326, 0.222, 0.087)
  box(p, thyme, 0, 1.693, 0.307, 0.803, 0.54, 0.222, 0.085)
  for (const y of [1.253, 1.556]) {
    for (const x of [-0.288, -0.085]) box(p, brass, x, y, 0.447, 0.043, 0.053, 0.074)
    box(p, oat, -0.187, y, 0.494, 0.301, 0.047, 0.052, 0.021)
  }
  box(p, brass, 0.21, 1.789, 0.424, 0.217, 0.051, 0.017)
  const card = group(p, 0.128, 1.037, 0.426, -0.01)
  card.rotation.z = -0.165
  box(card, oat, 0, 0, 0, 0.232, 0.28, 0.011)
  box(card, 0x60a6bd, 0, 0.016, 0.008, 0.203, 0.196, 0.009)
  box(card, 0x4c865a, 0, -0.048, 0.014, 0.204, 0.068, 0.009)
  cyl(card, peach, 0, 0.121, 0.015, 0.034, 0.023).rotation.x = Math.PI / 2
  cyl(p, 0xffcf56, -0.183, 0.829, 0.433, 0.048, 0.025).rotation.x = Math.PI / 2
}

function espresso(parent: Parent) {
  const p = group(parent, -0.011, 0.765, 0.53)
  box(p, peach, 0, 0.301, -0.093, 0.773, 0.597, 0.372, 0.069)
  box(p, 0x8f3725, 0, 0.243, 0.096, 0.618, 0.371, 0.021)
  box(p, trim, 0, 0.051, 0.085, 0.751, 0.093, 0.389, 0.034)
  box(p, peach, 0, 0.494, 0.081, 0.77, 0.21, 0.366, 0.044)
  box(p, light(0xffd690), 0, 0.386, 0.199, 0.625, 0.018, 0.097)
  for (const side of [-1, 1]) {
    const x = side * 0.165
    cyl(p, trim, x, 0.352, 0.168, 0.077, 0.073)
    box(p, black, x + side * 0.092, 0.353, 0.168, 0.151, 0.031, 0.038)
    const gauge = group(p, x, 0.499, 0.267)
    cyl(gauge, brass, 0, 0, 0, 0.071, 0.019).rotation.x = Math.PI / 2
    cyl(gauge, white, 0, 0, 0.014, 0.056, 0.012).rotation.x = Math.PI / 2
    box(gauge, trim, 0, 0.015, 0.021, 0.009, 0.046, 0.006).rotation.z = -side * 0.63
    cup(group(p, 0, 0.1, 0), oat, x, 0.167, true)
  }
  for (let i = 0; i < 3; i++) cyl(p, oat, -0.181 + i * 0.182, 0.659, 0, 0.074, 0.121, 0.059)
}

function pantry(parent: Parent) {
  box(parent, 0x815542, 0, 1.28, 0.054, 2.794, 2.56, 0.101)
  box(parent, 0xffeccd, 0.407, 1.551, 0.118, 1.973, 1.82, 0.044)
  // Mint glazed tiles with a cream grout line.
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 9; col++) {
      const glaze = [0x8cc8bb, 0x9acbbc, 0x81bdae][(row * col + row + col) % 3]
      box(parent, glaze, -0.457 + col * 0.216, 0.827 + row * 0.19, 0.143, 0.207, 0.18, 0.017)
    }
  box(parent, jade, 0.421, 0.377, 0.502, 1.879, 0.679, 0.721)
  for (let i = 0; i < 4; i++) {
    const x = -0.266 + i * 0.462
    box(parent, 0x4c9887, x, 0.382, 0.871, 0.438, 0.556, 0.056)
    box(parent, brass, x, 0.597, 0.913, 0.194, 0.026, 0.038)
  }
  plate(parent, oat, 0.419, 0.722, 0.514, 1.94, 0.086, 0.831, 0.055)
  for (const y of [1.608, 2.083]) {
    box(parent, honey, 0.42, y, 0.322, 1.896, 0.061, 0.361)
    box(parent, light(0xffdf9a), 0.42, y - 0.039, 0.445, 1.83, 0.018, 0.029)
  }
  const shelf = group(parent, 0, 1.64, 0)
  for (let i = 0; i < 4; i++) cup(shelf, [oat, peach, jade, white][i], -0.344 + i * 0.214, 0.329)
  for (let i = 0; i < 3; i++) {
    const h = [0.256, 0.303, 0.204][i]
    const x = 0.634 + i * 0.247
    cyl(shelf, [oat, jade, 0xeda541][i], x, h / 2, 0.328, 0.104, h)
    cyl(shelf, walnut, x, h, 0.328, 0.111, 0.036)
  }
  const upper = group(parent, 0, 2.115, 0)
  basil(upper, -0.304, 0.318)
  for (let i = 0; i < 5; i++)
    cyl(upper, i % 2 ? 0xd4ac83 : oat, 0.103, 0.019 + i * 0.044, 0.319, 0.163, 0.04, 0.174)
  for (let i = 0; i < 3; i++)
    cyl(upper, [peach, oat, jade][i], 0.512, 0.045 + i * 0.075, 0.321, 0.091, 0.094, 0.163)
  basil(upper, 1.101, 0.323)
  // A little inset basin and brass gooseneck tap.
  box(parent, trim, 0.872, 0.77, 0.565, 0.631, 0.02, 0.398, 0.009)
  box(parent, 0x789492, 0.872, 0.782, 0.565, 0.54, 0.008, 0.301)
  pipe(
    parent,
    brass,
    [
      [0.91, 0.763, 0.277],
      [0.91, 1.054, 0.287],
      [0.91, 1.133, 0.379],
      [0.91, 1.094, 0.519],
      [0.91, 1.024, 0.543],
    ],
    0.024,
  )
  espresso(parent)
  fridge(parent)
}

function island(parent: Parent) {
  const p = group(parent, -0.077, 0, 2.947)
  box(p, walnut, 0, 0.339, 0, 2.106, 0.674, 0.653, 0.048)
  for (let i = 0; i < 21; i++) box(p, honey, i * 0.1 - 1, 0.362, 0.334, 0.071, 0.594, 0.041)
  plate(p, 0xdda073, 0, 0.681, 0, 2.34, 0.117, 0.91, 0.183)
  plate(p, oat, 0, 0.754, 0, 2.376, 0.073, 0.934, 0.201)
  const surface = group(p, 0, 0.791, 0)
  basil(surface, -0.919, -0.134)
  cyl(surface, peach, 0.826, 0.081, -0.064, 0.136, 0.164, 0.263)
  for (let i = 0; i < 6; i++) {
    const fruit = group(surface, 0.826, 0.191, -0.064, i * 2.4)
    oval(
      fruit,
      [0xeb6438, 0xa5bc4f, 0xffad24][i % 3],
      i === 5 ? 0 : 0.141,
      i === 5 ? 0.102 : 0,
      0,
      0.179,
      0.171,
      0.176,
      [9, 6],
    )
  }
  const board = group(surface, -0.121, 0, -0.057, 0.165)
  plate(board, honey, 0, 0.024, 0, 0.799, 0.048, 0.492, 0.093)
  for (const side of [-1, 1]) {
    const roll = group(board, side * 0.183, 0.074, 0, side * 0.674)
    for (let j = -2; j <= 2; j++) {
      const layer = oval(
        roll,
        j % 2 ? 0xd07b26 : 0xf3a543,
        j * 0.062,
        0.045 - Math.abs(j) * 0.013,
        0.019 * j * j,
        0.126,
        0.144 - 0.028 * Math.abs(j),
        0.194 - 0.047 * Math.abs(j),
        [8, 5],
      )
      layer.rotation.y = -j * 0.412
    }
  }
  cup(surface, jade, -0.667, 0.206, true)
  cup(surface, peach, 0.46, 0.214, true)
  for (const side of [-1, 1]) {
    // Leave the aisle end clear for a standing coffee break.
    const stool = group(p, side * 0.5 - 0.245, 0, 0.821, side * 0.209)
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const leg = box(stool, walnut, x * 0.143, 0.247, z * 0.143, 0.054, 0.494, 0.054)
        leg.rotation.z = x * 0.17
        leg.rotation.x = -z * 0.17
      }
    for (const s of [-1, 1]) {
      box(stool, brass, 0, 0.179, 0.155 * s, 0.31, 0.022, 0.022)
      box(stool, brass, 0.155 * s, 0.179, 0, 0.022, 0.022, 0.31)
    }
    cyl(stool, jade, 0, 0.48, 0, 0.263, 0.106, 0.251)
    oval(stool, thyme, 0, 0.525, 0, 0.5, 0.072, 0.5, [12, 6])
  }
}

// Open on both aisle sides. All geometry enters the campus' static batches.
export function canteen(body: Parent) {
  const kitchen = group(body, -8.43, 0, -5.092)
  pantry(kitchen)
  island(kitchen)
}
