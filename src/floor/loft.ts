import * as T from 'three'
import { nook as windowTable, pong } from './officeRoutes'
import { leaves } from './officeDecor'
import { box, cyl, group, light, oval, plate, texture, type Parent } from './parts'
import { black, trim, white } from './palette'

const cedar = 0xb1663d
const honey = 0xe8ab69
const teal = 0x087872

// A continuous view across the panes, with brick piers between warehouse bays.
export function windows(body: Parent) {
  const wall = group(body, 0, 0, -5.49)
  const map = texture(2048, 448, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 448)
    for (const [i, color] of ['#6c7ab9', '#e6929e', '#ffc194', '#ffe29f'].entries())
      sky.addColorStop(i / 3, color)
    c.fillStyle = sky
    c.fillRect(0, 0, 2048, 448)
    c.fillStyle = '#fff2ad'
    c.beginPath()
    c.arc(1584, 94, 66, 0, Math.PI * 2)
    c.fill()
    for (let i = 0; i < 13; i++) {
      c.fillStyle = '#ffe3c568'
      c.beginPath()
      c.ellipse(
        (i * 473) % 2048,
        27 + ((i * 87) % 124),
        54 + ((i * 673) % 66),
        5,
        0,
        0,
        Math.PI * 2,
      )
      c.fill()
    }
    for (const [layer, color] of ['#bf7c91', '#875f82', '#4a486d'].entries()) {
      for (let i = 0; i < 39; i++) {
        const x = i * 56 - 26 + layer * 13
        const y = Math.floor(64 + layer * 87 + Math.abs(Math.sin(i * 27.23 + layer)) * 120)
        c.fillStyle = color
        c.fillRect(x, y, 64, 448 - y)
        c.fillRect(x + 15, y - 13, 22, 14)
        if (i % 4 === 2) c.fillRect(x + 34, y - 61, 3, 59)
        c.fillStyle = '#ffdd9894'
        for (let j = 0; j < 27; j++)
          if ((j * 13 + i * 7) % 9 > 4)
            c.fillRect(x + 7 + (j % 3) * 15, y + 14 + Math.floor(j / 3) * 19, 8, 10)
      }
    }
  })
  const view = new T.Mesh(new T.PlaneGeometry(20, 4.33), new T.MeshBasicMaterial({ map }))
  view.position.set(0, 2.165, 0)
  wall.add(view)
  for (let i = 0; i <= 24; i++) {
    const x = (20 * i) / 24 - 10
    box(wall, trim, x, 2.17, 0.041, 0.048, 4.36, 0.07)
    if (i % 4 === 0) {
      box(wall, 0x954432, x, 2.18, 0.097, 0.27, 4.36, 0.258)
      for (let j = 0; j < 17; j++)
        box(wall, j % 3 ? 0xc6643f : 0xb85535, x, 0.12 + j * 0.259, 0.227, 0.262, 0.236, 0.034)
    }
  }
  for (let i = 1; i <= 5; i++) box(wall, trim, 0, i * 0.865, 0.045, 20, 0.055, 0.07)
  box(wall, 0x61362d, 0, 4.35, 0.04, 20.2, 0.161, 0.375)
  for (const x of [-6.67, -1.66, 3.33, 8.33]) {
    const cord = group(wall, x, 4.3, 0.58)
    box(cord, black, 0, 0, -0.23, 0.067, 0.08, 0.57)
    cyl(cord, black, 0, -0.44, 0, 0.017, 0.89)
    cyl(cord, x < 0 ? 0xe86d32 : teal, 0, -1, 0, 0.361, 0.258, 0.121)
    oval(cord, light(0xffebaa), 0, -1.132, 0, 0.57, 0.16, 0.57)
  }
  // Trailing greenery softens the hard edges of the window bays.
  for (const x of [-9.43, -4.93, 0.06, 6.74, 9.57]) {
    const basket = group(body, x, 3.33 + 0.013 * Math.cos(x * 2.5), -4.82)
    box(basket, trim, 0, 1.012, -0.255, 0.055, 0.072, 0.736)
    cyl(basket, 0xc97643, 0, 0, 0, 0.187, 0.32, 0.284)
    for (const side of [-1, 1]) {
      box(basket, 0x754834, side * 0.146, 0.58, 0, 0.018, 1.04, 0.021).rotation.z = side * 0.235
      for (let j = 0; j < 11; j++) {
        const leaf = oval(
          basket,
          j % 2 ? 0x4d9144 : 0x8ca942,
          side * (0.26 + 0.12 * Math.sin(j * 0.65)),
          0.17 - 0.087 * j,
          0.15,
          0.17,
          0.243,
          0.075,
          [7, 4],
        )
        leaf.rotation.z = side * (j % 2 ? 1 : -1) * 0.7
      }
    }
    leaves(basket, 0, -0.035, 0, 0.49, cedar)
  }
}

// The window steps double as a tiny all-hands amphitheatre.
function terrace(body: Parent) {
  for (let i = 0; i < 3; i++) {
    const z = -4.79 + i * 0.85
    const h = 1.17 - i * 0.39
    box(body, cedar, 8.5, h / 2, z, 2.92, h, 0.849)
    box(body, honey, 8.5, h, z, 2.94, 0.079, 0.876, 0.032)
    box(body, light(0xffcc77), 8.5, h - 0.07, z + 0.43, 2.82, 0.023, 0.009)
    const pad = group(body, i === 1 ? 9.13 : 7.85, h + 0.107, z, i === 2 ? -0.19 : 0.07)
    box(pad, [0xfac03f, teal, 0xc14d44][i], 0, 0, 0, 0.76, 0.14, 0.594, 0.064)
    box(pad, 0xffdca4, -0.21, 0.071, 0, 0.053, 0.006, 0.545)
  }
  leaves(body, 9.45, 1.21, -4.87, 1.29, 0xff9355)
  // A broad planter separates the quiet nook from the lab.
  for (let j = 0; j < 2; j++) {
    const divider = group(body, 9.65, 0, -1.16 + j * 3.52)
    box(divider, cedar, 0, 0.28, 0, 0.59, 0.56, 3.38, 0.046)
    box(divider, 0x562c26, 0, 0.562, 0, 0.54, 0.026, 3.26)
    for (let i = 0; i < 5; i++)
      leaves(divider, 0, 0.248, 0.64 * i - 1.25, 0.72 + 0.15 * ((i + 2 * j) % 4), 0xa35833)
  }
  const nook = group(body, windowTable.x, 0, windowTable.z, windowTable.yaw)
  cyl(nook, trim, 0, 0.053, 0, 0.37, 0.087)
  cyl(nook, trim, 0, 0.384, 0, 0.073, 0.687)
  cyl(nook, honey, 0, 0.749, 0, 0.658, 0.092)
  for (const z of [-1.03, 1.03]) {
    const stool = group(nook, 0, 0, z, z > 0 ? Math.PI : 0)
    cyl(stool, cedar, 0, 0.2, 0, 0.208, 0.4, 0.13)
    cyl(stool, 0xff9637, 0, 0.443, 0, 0.316, 0.12)
    box(stool, 0xf27a24, 0, 0.632, -0.246, 0.582, 0.421, 0.152, 0.074)
  }
  leaves(nook, 0, 0.799, 0, 0.41, white)
  for (const side of [-1, 1]) {
    cyl(nook, side === 1 ? white : teal, 0.14, 0.89, 0.409 * side, 0.087, 0.198)
    cyl(nook, 0x47221b, 0.14, 0.991, 0.409 * side, 0.072, 0.01)
  }
}

function pingPong(body: Parent) {
  const table = group(body, pong.x, 0, pong.z, pong.yaw)
  for (const x of [-0.632, 0.632])
    for (const z of [-1.258, 1.258]) {
      box(table, trim, x, 0.387, z, 0.091, 0.774, 0.091)
      box(table, 0xe76a32, x, 0.098, z, 0.11, 0.139, 0.11)
    }
  box(table, 0x126085, 0, 0.772, 0, 1.856, 0.132, 3.323, 0.043)
  for (const x of [-0.87, 0, 0.87]) box(table, white, x, 0.841, 0, 0.025, 0.007, 3.235)
  for (const z of [-1.61, 1.61]) box(table, white, 0, 0.841, z, 1.753, 0.007, 0.025)
  for (const x of [-0.95, 0.95]) box(table, black, x, 0.92, 0, 0.057, 0.409, 0.057)
  for (let j = 0; j < 5; j++)
    box(table, j === 4 ? white : trim, 0, 0.866 + j * 0.051, 0, 1.916, 0.024, 0.025)
}

function entry(body: Parent) {
  // Low shelving and open gaps maintain sightlines from the cutaway.
  for (const x of [-4.61, 4.74]) {
    const shelf = group(body, x, 0, 6.46)
    for (const y of [0.09, 0.56]) box(shelf, cedar, 0, y, 0, 4.14, 0.106, 0.593)
    for (let i = -2; i <= 2; i++) box(shelf, cedar, i * 1.01, 0.313, 0, 0.064, 0.45, 0.554)
    for (let i = 0; i < 27; i++) {
      if (i % 7 === 0) continue
      const h = 0.232 + 0.045 * ((i * 7) % 4)
      box(
        shelf,
        [0xed7951, 0x423758, 0x388787, 0xe9b45d, 0xffebbe][i % 5],
        (i - 13.8) * 0.14,
        0.146 + h / 2,
        0,
        0.113,
        h,
        0.425,
      )
    }
    leaves(shelf, 1.53, 0.615, 0, 0.724, 0xe6793c)
    leaves(shelf, -1.59, 0.615, 0, 0.46, white)
    for (let i = 0; i < 3; i++)
      box(
        shelf,
        [teal, 0xf4d08a, 0xdf5028][i],
        -0.67,
        0.65 + i * 0.072,
        0,
        0.589,
        0.069,
        0.412,
      ).rotation.y = Math.sin(i + x) * 0.24
  }
  for (const x of [-9.62, 8.55, 9.49]) {
    leaves(
      body,
      x,
      0,
      x < 0 ? 6.32 : 5.83 + 0.39 * Math.sin(x),
      x === 8.55 ? 1 : x < 0 ? 1.14 : 1.67,
      x < 0 ? 0xe48a3d : 0xd1b083,
    )
  }
  const mat = group(body, 0, 0, 6.1)
  plate(mat, 0xac4834, 0, 0.015, 0, 3.38, 0.028, 1.4, 0.151)
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++)
      box(mat, 0xffc87d, (1.21 + i * 0.106) * s, 0.032, 0, 0.054, 0.005, 1.38)
  const logo = texture(512, 192, (c) => {
    c.fillStyle = '#fff1c6'
    c.font = 'bold 126px sans-serif'
    c.textAlign = 'center'
    c.fillText('Factory', 256, 139)
  })
  const text = new T.Mesh(
    new T.PlaneGeometry(1.991, 0.747),
    new T.MeshBasicMaterial({ map: logo, transparent: true }),
  )
  text.rotation.x = -Math.PI / 2
  text.position.y = 0.034
  mat.add(text)
}
export function* loft(body: Parent) {
  terrace(body)
  yield
  pingPong(body)
  entry(body)
  yield
}
