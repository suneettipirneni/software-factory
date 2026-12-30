import * as T from 'three'
import { box, group, light, texture, type Parent } from './parts'
import { black, steel } from './palette'

// One mipmapped atlas keeps the fine grout, chamfers and floor occlusion
// stable even when the viewport is smaller than a single tile in the atlas.
export function deck(parent: Parent, wood: boolean, factory = false) {
  const map = texture(1536, 1200, (ctx) => {
    ctx.fillStyle = '#070910'
    ctx.fillRect(0, 0, 1536, 1200)
    const rows = wood ? 26 : 11
    const h = 1200 / rows
    const w = 1536 / (wood ? 4 : 13)
    for (let j = 0; j < rows; j++) {
      for (let i = -1; i < 1536 / w; i++) {
        const x = (i + (wood && j % 2 ? 0.5 : 0)) * w
        const y = j * h
        const grade = ctx.createLinearGradient(x, y, x + w, y + h)
        grade.addColorStop(0, wood ? '#885937' : '#414759')
        grade.addColorStop(1, wood ? '#72503c' : '#303747')
        ctx.fillStyle = grade
        ctx.fillRect(x + 1, y + 1, w - 2, h - 2)
        ctx.fillStyle = '#dceeff38'
        ctx.fillRect(x + 1, y + 1, w - 2, 1.6)
        ctx.fillRect(x + 1, y + 1, 1.6, h - 2)
        if (!wood) {
          ctx.fillStyle = '#161d29'
          for (const corner of [7, w - 7]) ctx.fillRect(x + corner, y + 5, 2, 2)
        }
      }
    }
    // Diffuse bounce from the banks of equipment and the traffic lane.
    for (const [x, y, r, col] of [
      [0.85, 0.36, 0.23, '#4675b39c'],
      [0.2, 0.38, 0.19, '#925e4085'],
      [0.49, 0.44, 0.28, '#635f937d'],
    ] as const) {
      const gradient = ctx.createRadialGradient(1536 * x, 1200 * y, 0, 1536 * x, 1200 * y, 1536 * r)
      gradient.addColorStop(0, col)
      gradient.addColorStop(1, '#00000000')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 1536, 1200)
    }
    ctx.translate(768, 600)
    ctx.scale(1536 / 13.64, 1200 / 10.7)
    ctx.fillStyle = '#01020b'
    if (factory) {
      ctx.fillStyle = '#121921'
      ctx.fillRect(-6.52, -1.39, 13.04, 1.79)
      for (let i = -5; i < 6; i++) {
        ctx.fillStyle = '#1d2630'
        ctx.fillRect(i * 1.176 - 0.578, -1.34, 1.146, 1.674)
        ctx.fillStyle = '#737976'
        for (const dir of [-1, 1]) {
          ctx.beginPath()
          ctx.moveTo(i * 1.176 - 0.208, -0.754 + dir * 0.22)
          ctx.lineTo(i * 1.176 - 0.425, -0.754)
          ctx.lineTo(i * 1.176 - 0.29, -0.754)
          ctx.lineTo(i * 1.176 - 0.073, -0.754 + dir * 0.22)
          ctx.fill()
        }
      }
      ctx.fillStyle = '#01020b'
      ctx.shadowColor = '#000009'
      for (const x of [-1.45, 1.054, 5.08]) {
        for (const radius of [46, 15]) {
          ctx.shadowBlur = radius
          ctx.fillRect(x - 1.1, 1.043, 2.2, 1.18)
        }
      }
    }
    // Large fixed footprints. The moving crew casts separate contact shadows.
    for (const [x, z, w, d] of [
      [0, -3.51, 4.62, 2.8],
      [-5.15, -3.46, 2.92, 2.81],
      [-5.24, 1.415, 2.44, 2.52],
      [4.9, -3.97, 3.26, 1.85],
      [-3.83, 4.214, 1.55, 1.07],
    ]) {
      ctx.shadowColor = '#000008ec'
      for (const radius of [64, 21]) {
        ctx.shadowBlur = radius
        ctx.fillRect(x - w / 2, z - d / 2, w, d)
      }
    }
  })
  const surface = new T.Mesh(
    new T.PlaneGeometry(13.64, 10.7),
    new T.MeshStandardMaterial({
      map,
      metalness: wood ? 0.14 : factory ? 0.26 : 0.4,
      roughness: wood ? 0.43 : factory ? 0.57 : 0.4,
    }),
  )
  surface.rotation.x = -Math.PI / 2
  surface.position.y = -0.003
  surface.receiveShadow = true
  parent.add(surface)
}

// Fluted steel cladding and recessed side lights turn blank faces into service panels.
export function cladding(
  p: Parent,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  accent: number,
) {
  const panel = group(p, x, y, z, Math.PI / 2)
  box(panel, black, 0, 0, 0, w, h, 0.04, 0.016)
  const n = Math.floor(w / 0.14)
  for (let i = 1; i < n; i++) box(panel, steel, w * (i / n - 0.5), 0, 0.039, 0.066, h - 0.12, 0.053)
  box(panel, light(accent), 0, h / 2 + 0.04, 0.048, w, 0.035, 0.041)
}
export function parcels(p: Parent, lane = false) {
  for (let i = 0; i < (lane ? 2 : 3); i++) {
    const g = group(p, 0, (lane ? 0.397 : 0.23) + i * 0.42, lane ? 1.839 - i * 0.079 : 1.581)
    box(g, 0x9a6342, 0, 0, 0, 1.2, 0.398, 0.614, 0.022)
    for (const side of [-1, 1]) box(g, 0x49322c, side * 0.4, 0, 0, 0.059, 0.412, 0.628)
    box(g, 0xe5d7c4, 0, 0, 0.313, 0.39, 0.19, 0.012)
    for (let j = 0; j < 6; j++)
      box(g, black, -0.125 + j * 0.05, 0, 0.323, j % 3 ? 0.013 : 0.032, 0.113, 0.008)
  }
}
export function serverBase(p: Parent) {
  box(p, black, 0, 0.124, 0, 1.04, 0.228, 1.86, 0.04)
  for (let i = 0; i < 4; i++)
    box(
      p,
      light(i === 1 ? 0x79fac3 : 0x80bfff),
      -0.28 + i * 0.11,
      0.145,
      0.941,
      0.064,
      0.045,
      0.024,
    )
  cladding(p, 0.513, 1.14, 0, 1.45, 1.41, 0x84d5ff)
}
