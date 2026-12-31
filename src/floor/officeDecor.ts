import * as T from 'three'
import { box, cyl, group, light, oval, texture, type Parent } from './parts'
import { black, trim, white } from './palette'

// One plant silhouette, from desk succulents to the tall palms in the aisle.
export function leaves(parent: Parent, x: number, y: number, z: number, size: number, pot: number) {
  const p = group(parent, x, y, z, x * 2 + z)
  p.scale.setScalar(size)
  cyl(p, pot, 0, 0.18, 0, 0.162, 0.36, 0.231)
  cyl(p, pot, 0, 0.348, 0, 0.242, 0.052)
  cyl(p, 0x472c2a, 0, 0.377, 0, 0.213, 0.012)
  for (let i = 0; i < 11; i++) {
    const spray = group(p, 0, 0.36, 0, i * 2.4)
    const tilt = 0.26 + i * 0.099
    const h = 1.02 - i * 0.053
    spray.rotation.z = tilt
    const green = [0x348a60, 0x65b850, 0x1a7054, 0x88bd46][i % 4]
    const leaf = oval(spray, green, -0.043, h * 0.72, 0, 0.098, h * 0.68, 0.219, [8, 5])
    leaf.rotation.z = 0.32
    box(spray, green, 0, h * 0.29, 0, 0.021, h * 0.58, 0.023)
  }
}

function lamp(parent: Parent) {
  const p = group(parent, -0.542, 0, 0.063, -0.12)
  cyl(p, trim, 0, 0.014, 0, 0.105, 0.028)
  box(p, trim, -0.046, 0.156, 0, 0.029, 0.307, 0.03).rotation.z = 0.31
  box(p, trim, 0.007, 0.371, 0, 0.029, 0.265, 0.031).rotation.z = -0.91
  const shade = group(p, 0.141, 0.403, 0)
  shade.rotation.z = 0.35
  cyl(shade, 0xff8a3f, 0, 0, 0, 0.123, 0.145, 0.061)
  cyl(shade, light(0xffedab), 0, -0.074, 0, 0.115, 0.013)
  oval(shade, light(0xfff6c1), 0, -0.079, 0, 0.093, 0.071, 0.093, [8, 4])
}

function duck(parent: Parent) {
  const p = group(parent, -0.502, 0, 0.046, 0.64)
  oval(p, 0xffb00c, 0, 0.076, 0, 0.19, 0.147, 0.234, [10, 6])
  oval(p, 0xffc11b, 0, 0.169, 0.058, 0.156, 0.155, 0.148, [10, 6])
  oval(p, 0xff5219, 0, 0.153, 0.142, 0.103, 0.042, 0.092, [8, 4])
  for (const side of [-1, 1])
    oval(p, black, 0.054 * side, 0.183, 0.109, 0.027, 0.027, 0.027, [6, 4])
}

export function desktop(parent: Parent, index: number, accent: number) {
  const color = [0x243245, 0x805564, 0x476260, 0x554770, 0x7e4731][index % 5]
  if (index % 4 !== 0) box(parent, color, 0, 0.003, 0.152, 0.913, 0.006, 0.338)
  switch (index % 6) {
    case 0:
    case 4:
      lamp(parent)
      break
    case 1:
      duck(parent)
      break
    case 2:
      for (let i = 0; i < 3; i++) {
        const book = group(parent, -0.519, 0.031 + i * 0.06, 0.049, Math.sin(index + i) * 0.186)
        box(book, [0x417e97, 0xe26944, accent][i], 0, 0, 0, 0.196, 0.059, 0.261)
        box(book, white, 0, 0, 0.132, 0.173, 0.037, 0.007)
      }
      break
    case 3:
      leaves(parent, -0.508, 0, -0.03, 0.36, 0xf28a52)
      break
    case 5:
      cyl(parent, accent, -0.51, 0.079, 0.043, 0.074, 0.158, 0.082)
      cyl(parent, 0x502c20, -0.51, 0.16, 0.043, 0.071, 0.006)
      break
  }
}

// A miniature cabinet with a striped housing, glass, joystick and buttons.
function arcade(body: Parent, x: number, z: number) {
  const p = group(body, x, 0, z, 0.58)
  p.scale.setScalar(0.98)
  box(p, 0x422963, 0, 0.769, 0, 0.703, 1.542, 0.676, 0.052)
  box(p, 0xe4548c, 0, 1.529, 0.078, 0.764, 0.25, 0.854, 0.049)
  box(p, trim, 0, 1.53, 0.509, 0.667, 0.182, 0.015)
  for (let i = 0; i < 5; i++)
    box(
      p,
      light(i % 2 ? 0xffc560 : 0xff729d),
      -0.21 + i * 0.105,
      1.528,
      0.522,
      0.06,
      0.104,
      0.012,
    ).rotation.z = -0.33
  const screen = group(p, 0, 1.097, 0.361)
  screen.rotation.x = -0.119
  box(screen, black, 0, 0, 0, 0.649, 0.569, 0.088, 0.04)
  box(screen, light(0x112443), 0, 0, 0.046, 0.547, 0.45, 0.011)
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 5; i++)
      box(
        screen,
        light([0xff6e91, 0xffbb50, 0x80f4c3][j]),
        i * 0.097 - 0.193,
        0.158 - j * 0.054,
        0.057,
        0.084,
        0.038,
        0.012,
      )
  box(screen, light(white), 0.083, -0.105, 0.057, 0.03, 0.03, 0.012)
  box(screen, light(0x64ddfa), 0.008, -0.174, 0.057, 0.143, 0.033, 0.012)
  box(p, 0x774aca, 0, 0.746, 0.337, 0.736, 0.132, 0.427, 0.023)
  cyl(p, black, -0.169, 0.869, 0.442, 0.017, 0.108)
  oval(p, 0xff3349, -0.169, 0.943, 0.442, 0.084, 0.084, 0.084, [10, 6])
  for (const x of [0.082, 0.194]) cyl(p, 0xffc41e, x, 0.833, 0.446, 0.039, 0.042)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      box(
        p,
        [0x54efe2, 0xff76b0, 0xfbc15a][i],
        side * 0.355,
        0.574 + 0.162 * i,
        0,
        0.018,
        0.104,
        0.722,
      ).rotation.x = -0.63
    box(p, 0xfe777c, side * 0.309, 0.337, 0.339, 0.026, 0.573, 0.012)
  }
  box(p, black, 0, 0.486, 0.342, 0.223, 0.188, 0.031)
  box(p, light(0xffbc63), 0, 0.516, 0.365, 0.078, 0.03, 0.016)
}

export function mural(wall: Parent) {
  const map = texture(768, 384, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 384)
    sky.addColorStop(0, '#231b50')
    sky.addColorStop(0.55, '#7142ae')
    sky.addColorStop(1, '#ff9780')
    c.fillStyle = sky
    c.fillRect(0, 0, 768, 384)
    c.fillStyle = '#ffeed0'
    for (let i = 0; i < 48; i++) {
      c.beginPath()
      c.arc((i * 103) % 768, (i * 83) % 219, 1 + (i % 3), 0, Math.PI * 2)
      c.fill()
    }
    c.shadowColor = '#ff8b52'
    c.shadowBlur = 32
    c.fillStyle = '#ffbb72'
    c.beginPath()
    c.arc(417, 220, 133, 0, Math.PI * 2)
    c.fill()
    c.shadowBlur = 0
    c.fillStyle = '#e1627c'
    for (let i = 0; i < 7; i++) c.fillRect(283, 206 + i * 16, 265, 3 + i)
    for (let i = 0; i < 3; i++) {
      c.fillStyle = ['#a9548e', '#572a86', '#211f58'][i]
      c.beginPath()
      c.moveTo(0, 384)
      for (let j = 0; j <= 12; j++)
        c.lineTo(
          j * 64,
          145 +
            60 * i +
            Math.sin(j * 0.64) * 32 +
            Math.sin(j * 1.07 + i) * 31 +
            Math.min(j, 12 - j) * 15,
        )
      c.lineTo(768, 384)
      c.fill()
    }
  })
  const display = new T.Mesh(new T.PlaneGeometry(2.655, 1.309), new T.MeshBasicMaterial({ map }))
  display.position.set(0, 1.45, 0.37)
  wall.add(display)
}

export function amenities(body: Parent) {
  arcade(body, -9.46, 0.6)
  leaves(body, -7.2, 0, 6.22, 1.061, 0xff8757)
  leaves(body, -6.479, 0, -4.386, 1.148, 0xe6ab66)
  leaves(body, 6.96, 0, -2.966, 1.237, white)
  leaves(body, 6.477, 0, 4.586, 0.814, 0xe57851)
  leaves(body, 0, 0, -2.55, 0.996, 0xf9c8a2)
  leaves(body, 0.98, 0, 5.3, 0.971, 0xe57c53)
}

// Draped cord anchored to the timber, over the team planning wall.
export function garland(wall: Parent) {
  for (const end of [-1, 1]) {
    leaves(wall, end * 2.651, 1.611, 0.338, 0.487, 0xe37947)
    const strand = group(wall, end * 1.625, 2.454, 0.371)
    const height = (x: number) => 0.19 * (x / 1.625) ** 2 - 0.19
    for (let i = 0; i < 10; i++) {
      const x = i * 0.325 - 1.625
      const angle = Math.atan2(height(x + 0.325) - height(x), 0.325)
      box(strand, trim, x + 0.1625, height(x + 0.1625), 0, 0.337, 0.019, 0.017).rotation.z = angle
      if (i !== 0) {
        box(strand, trim, x, height(x) - 0.023, 0, 0.033, 0.052, 0.032)
        oval(
          strand,
          light(i % 3 === 0 ? 0xffc465 : 0xffefbe),
          x,
          height(x) - 0.085,
          0,
          0.089,
          0.108,
          0.089,
          [8, 5],
        )
      }
    }
  }
}
