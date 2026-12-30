import { planter } from './planter'
import { serverBase } from './finishes'
import * as T from 'three'
import { box, cyl, group, light, texture, pipe, plate, ring, type Parent } from './parts'
import { steel, black, trim, white, yellow, oak, cyan, type Skin } from './palette'
export function sign(
  p: Parent,
  text: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
) {
  const map = texture(512, 96, (c) => {
    c.fillStyle = '#141922'
    c.fillRect(0, 0, 512, 96)
    c.fillStyle = '#fff'
    c.font = 'bold 62px sans-serif'
    c.textAlign = 'center'
    c.fillText(text, 256, 71, 479)
  })
  const face = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }))
  face.position.set(x, y, z)
  p.add(face)
}
export function stripes(p: Parent, x: number, z: number, w: number, y = 0.02) {
  box(p, black, x, y, z, w, 0.014, 0.16)
  for (let i = 0.1; i < w - 0.08; i += 0.22)
    box(p, yellow, x + i - w / 2, y + 0.012, z, 0.096, 0.012, 0.166).rotation.y = 0.4
}
export function display(
  p: Parent,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  bars = false,
) {
  box(p, black, x, y, z, w, h, 0.1, 0.04)
  box(p, 0x0c2941, x, y, z + 0.052, w * 0.9, h * 0.83, 0.01)
  // Draw the editor chrome as part of the emissive batch. Small blocks of
  // indented syntax keep their silhouette at room scale without tiny text.
  if (!bars) {
    const ink = light(0x649db6)
    const accent = light(0xffbe79)
    const token = (u: number, v: number, width: number, pigment = ink) =>
      box(p, pigment, x + w * u, y + h * v, z + 0.059, w * width, h * 0.037, 0.005)
    token(-0.318, 0.33, 0.134, cyan)
    token(-0.143, 0.33, 0.134)
    token(0.37, 0.33, 0.05, accent)
    for (const [i, indent] of [0, 1, 2, 2, 1, 0].entries()) {
      const line = 0.187 - i * 0.096
      const offset = indent * 0.066
      token(-0.376, line, 0.021)
      token(-0.241 + offset, line, 0.12, i % 3 === 1 ? accent : cyan)
      const span = [0.27, 0.36, 0.13, 0.29, 0.189, 0.08][i]
      token(-0.15 + offset + span / 2, line, span)
    }
    return
  }
  const n = 9
  for (let i = 0; i < n; i++) {
    const a = 0.15 + 0.58 * Math.abs(Math.sin(3.7 * i + 0.49))
    box(
      p,
      i % 2 ? cyan : light(0x3c97ff),
      x + w * (i - 4) * 0.084,
      y + ((a - 0.75) * h) / 2,
      z + 0.06,
      w * 0.054,
      h * a,
      0.012,
    )
  }
}
export function plant(p: Parent, x: number, z: number) {
  planter(p, x, z)
}
export function depot(p: Parent, skin: Skin) {
  const g = group(p, -5.15, 0, -3.46)
  box(g, trim, 0, 0.982, 0, 2.92, 1.964, 2.81, 0.102)
  box(g, steel, 0, 1.97, 0, 3.02, 0.135, 2.91, 0.06)
  for (const x of [-0.69, 0.69]) {
    box(g, black, x, 0.95, 1.414, 1.15, 1.28, 0.064)
    for (let i = 0; i < 9; i++) box(g, trim, x, 0.47 + i * 0.131, 1.467, 1.04, 0.063, 0.083)
    cyl(g, trim, x, 2.068, -0.495, 0.547, 0.114)
    if (skin === 'Factory' || skin === 'Kitchen') {
      cyl(g, steel, x, 3.15, -0.48, 0.403, 2.15, 0.315)
      for (const y of [3.52, 3.91])
        cyl(g, skin === 'Kitchen' ? oak : yellow, x, y, -0.48, 0.369, 0.178)
      cyl(g, steel, x, 4.22, -0.48, 0.367, 0.103)
      cyl(g, black, x, 4.273, -0.48, 0.302, 0.023)
      for (let i = 0; i < 4; i++) cyl(g, trim, x, 2.35 + i * 0.31, -0.48, 0.416 - i * 0.011, 0.021)
    } else if (skin === 'Studio') {
      for (let i = 0; i < 2; i++) {
        cyl(g, black, x, 2.52 + i, 0.27, 0.46, 0.24).rotation.x = Math.PI / 2
        cyl(g, yellow, x, 2.52 + i, 0.42, 0.31, 0.08).rotation.x = Math.PI / 2
      }
    } else {
      box(g, white, x, 2.48, 0, 1, 0.84, 1.4, 0.075)
      box(g, black, x, 2.48, 0.72, 0.82, 0.19, 0.052)
    }
  }
  for (let i = 0; i < 2; i++) {
    const z = 0.34 + i * 0.29
    pipe(
      g,
      steel,
      [
        [-1.07, 1.1, 1.43],
        [-1.15, 1.12, 1.95],
        [-1.15, 0.85, 2.19],
        [-1.15, 0.12, 2.19 + z],
      ],
      0.082,
    )
  }
  for (const x of [-1.25, 0, 1.25]) box(g, yellow, x, 0.338, 1.81, 0.046, 0.673, 0.046)
  for (const y of [0.3, 0.672]) box(g, yellow, 0, y, 1.81, 2.56, 0.046, 0.046)
}
export function lead(p: Parent, skin: Skin, wall: number) {
  const g = group(p, 0, 0, -3.51)
  box(g, wall, 0, 0.742, 0, 4.62, 1.46, 2.8, 0.061)
  box(g, black, 0, 0.665, 1.405, 1.72, 1.34, 0.115)
  for (const x of [-0.39, 0.39]) {
    box(g, 0x455461, x, 0.641, 1.468, 0.734, 1.274, 0.03)
    box(g, light(0xffd78f), x, 0.67, 1.49, 0.69, 0.037, 0.019)
  }
  box(g, steel, 0, 1.48, 0.46, 4.82, 0.16, 3.71, 0.062)
  box(g, black, 0, 2.31, -0.866, 4.62, 1.64, 1.1)
  for (const x of [-2.16, 2.16]) {
    box(g, wall, x, 2.31, 0, 0.253, 1.68, 2.74, 0.036)
    for (let i = 0; i < 10; i++)
      box(g, steel, x * 1.251, 0.074 * i, 2.14 - i * 0.239, 0.7, 0.145 * i + 0.03, 0.25)
    box(g, yellow, x * 1.395, 0.985, 1.06, 0.042, 0.07, 2.89).rotation.x = 0.535
  }
  for (const x of [-1.23, 1.23]) {
    display(g, x, 2.39, -0.303, 1.348, 0.936, x > 0)
    box(g, light(0xffdb97), x, 2.98, 0.352, 1.35, 0.036, 0.131)
  }
  box(g, steel, 0, 3.19, -0.108, 4.91, 0.212, 2.936, 0.07)
  box(g, light(0xbbaeff), 0, 3.08, 1.334, 4.47, 0.05, 0.05)
  for (const x of [-1.61, 1.61]) {
    box(g, light(0xffce92), x, 1.1, 1.424, 0.12, 0.32, 0.055)
    box(g, black, x, 1.3, 1.445, 0.2, 0.068, 0.09)
  }
  box(g, wall, 0, 3.32, -0.108, 4.54, 0.075, 2.6)
  if (skin === 'Kitchen')
    for (let i = -9; i <= 9; i++) box(g, 0x195545, i * 0.234, 3.4, -0.11, 0.18, 0.09, 2.6)
  else {
    box(g, trim, -1.43, 3.48, -0.46, 1, 0.29, 0.86, 0.046)
    for (let i = 0; i < 6; i++) box(g, black, -1.72 + i * 0.116, 3.641, -0.46, 0.059, 0.032, 0.72)
    cyl(g, black, 1.66, 3.6, -0.6, 0.048, 0.596)
    cyl(g, steel, 1.66, 3.89, -0.6, 0.43, 0.097).rotation.x = 0.935
  }
  for (const x of [-1.68, 1.68]) {
    box(g, trim, x, 1.71, 1.925, 0.066, 0.43, 0.065)
    box(g, trim, x, 1.94, 1.65, 0.071, 0.061, 0.64)
  }
  box(g, trim, 0, 1.82, 1.605, 3.5, 0.51, 0.42, 0.06)
  box(g, black, 0, 2.095, 1.61, 3.68, 0.089, 0.56)
  for (const x of [-2, 2]) plant(g, x, 1.88)
  sign(g, skin === 'Factory' ? 'FACTORY' : skin.toUpperCase(), 0, 1.494, 2.333, 1.22, 0.26)
}
export function checks(p: Parent, skin: Skin) {
  for (let j = 0; j < 3; j++) {
    const g = group(p, 3.79 + j * 1.113, 0, -3.97)
    plate(g, trim, 0, 1.08, 0, 1.02, 2.16, 1.85, 0.218)
    plate(g, steel, 0, 2.143, 0, 1.079, 0.165, 1.911, 0.252)
    plate(g, black, 0, 2.211, 0, 0.922, 0.064, 1.713, 0.342)
    for (const z of [-0.382, 0.382]) {
      cyl(g, steel, 0, 2.256, z, 0.339, 0.053)
      cyl(g, black, 0, 2.29, z, 0.289, 0.023)
      for (let i = 0; i < 5; i++) {
        const blade = group(g, 0, 2.31, z, (Math.PI * i) / 2.5)
        box(blade, steel, 0.149, 0, 0, 0.241, 0.021, 0.066)
      }
      cyl(g, trim, 0, 2.33, z, 0.092, 0.037)
      ring(g, steel, 0, 2.334, z, 0.21, 0.017).rotation.x = Math.PI / 2
    }
    serverBase(g)
    box(g, black, 0, 1.03, 0.93, 0.874, 1.72, 0.049)
    box(g, light(0x78ffc2), 0, 1.995, 0.93, 0.598, 0.067, 0.016)
    if (skin === 'Kitchen') {
      box(g, light(0xff7e29), 0, 0.811, 0.969, 0.7, 0.773, 0.024)
      for (const x of [-0.244, 0, 0.244])
        cyl(g, white, x, 1.62, 0.989, 0.061, 0.061).rotation.x = Math.PI / 2
    } else {
      display(g, 0, 1.436, 0.99, 0.737, 0.584, true)
      for (let i = 0; i < 5; i++) {
        const y = 0.353 + i * 0.15
        box(g, steel, 0, y, 0.992, 0.738, 0.118, 0.089, 0.027)
        box(g, black, 0.08, y, 1.043, 0.445, 0.062, 0.019)
        box(g, i === j ? light(0x53ffd0) : cyan, -0.239, y, 1.042, 0.083, 0.047, 0.023)
      }
    }
  }
}
