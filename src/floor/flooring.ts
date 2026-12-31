import * as T from 'three'
import { center, pods, seat, orientation, deskDepth } from './departments'
import { box, texture, type Parent } from './parts'

type Canvas = CanvasRenderingContext2D
function shade(c: Canvas, x: number, z: number, w: number, d: number, yaw = 0) {
  c.save()
  c.translate(x, z)
  c.rotate(-yaw)
  c.scale(w, d)
  const pool = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  pool.addColorStop(0, '#190d23b3')
  pool.addColorStop(0.68, '#20112d66')
  pool.addColorStop(1, '#2d192300')
  c.fillStyle = pool
  c.fillRect(-1, -1, 2, 2)
  c.restore()
}

function rugs(c: Canvas) {
  c.save()
  const [x, , z] = center('Planning')
  c.translate(x, z + 0.23)
  for (const [i, color] of ['#603a5a', '#d38678', '#754165', '#dc8874', '#904966'].entries()) {
    c.beginPath()
    c.ellipse(0, 0, 3.1 - i * 0.085, 2.08 - i * 0.085, 0, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  }
  shade(c, 0, 0, 2.65, 1.4)
  c.restore()

  for (const pod of pods) {
    c.save()
    const [bx, , bz] = center('Building')
    c.translate(bx + pod.x, bz + pod.z)
    c.rotate(-pod.yaw)
    c.fillStyle = pod.x < 0 ? '#365765' : '#47527a'
    c.fillRect(-1.46, -1.72, 2.92, 3.44)
    for (const edge of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        c.fillStyle = ['#dfa37c', '#e7cc98', '#bf6f51', '#d99b5c'][i]
        c.fillRect(-1.46, edge * (1.39 + i * 0.071) - 0.02, 2.92, i === 0 ? 0.08 : 0.033)
      }
      c.fillStyle = '#d7b386'
      for (let i = -1.435; i < 1.46; i += 0.067) c.fillRect(i, edge * 1.756 - 0.041, 0.032, 0.082)
    }
    c.restore()
  }

  c.save()
  const [rx, , rz] = center('Review')
  c.translate(rx, rz)
  c.rotate(-0.22)
  c.beginPath()
  c.ellipse(0, 0.22, 2.94, 2.22, 0, 0, Math.PI * 2)
  c.clip()
  c.fillStyle = '#e2b077'
  c.fillRect(-3, -3, 6, 6)
  for (const [i, color] of ['#b85344', '#eb945c', '#fcd99d', '#488984', '#305563'].entries()) {
    c.beginPath()
    c.moveTo(-3, 1.4 - i * 0.33)
    c.bezierCurveTo(-0.5, 3.63 - i * 0.34, 0, -1.72 - i * 0.39, 3, 0.67 - i * 0.41)
    c.lineWidth = 0.389
    c.strokeStyle = color
    c.stroke()
  }
  c.restore()
  shade(c, rx, rz - 1.3, 3.28, 1)
  shade(c, rx - 2.1, rz, 1, 2.42)
  shade(c, rx, rz, 1.96, 1)
}

// Paint in world units so contact shadows stay under the same objects when
// the room is rotated, zoomed or populated with a different team.
export function flooring(body: Parent) {
  const map = texture(2048, 1280, (c) => {
    c.scale(102.4, 102.4)
    c.translate(10, 5.5)
    c.fillStyle = '#805039'
    c.fillRect(-10, -5.5, 20, 12.5)
    for (let row = 0; row < 50; row++) {
      for (let col = -1; col < 11; col++) {
        const tone = (col * 5 + row * 7 + row * col + 54) % 5
        c.fillStyle = ['#ac7051', '#c58a64', '#b27351', '#b87c59', '#c18a63'][tone]
        c.fillRect(-10 + col * 2 + (row % 3) * 0.665, -5.5 + row * 0.25, 1.989, 0.237)
      }
    }
    // Sage terrazzo around the lab, smaller bistro tile behind the island.
    for (const [x, w, n] of [
      [0.55, 6.48, 12],
      [-10, 3.17, 10],
    ]) {
      const size = w / n
      c.fillStyle = '#92766a'
      c.fillRect(x, -5.5, w, Math.floor(5.5 / size) * size)
      for (let j = 0; j < Math.floor(5.5 / size); j++)
        for (let i = 0; i < n; i++) {
          const even = (i + j) % 2 === 0
          c.fillStyle = x > 0 ? (even ? '#638582' : '#6b9187') : even ? '#f5d6a7' : '#52716c'
          c.fillRect(x + size * i, -5.5 + size * j, size - 0.012, size - 0.012)
        }
    }
    rugs(c)
    for (const zone of ['Building', 'Testing'] as const)
      for (let i = 0; i < 8; i++) {
        const [x, , z] = seat(zone, i)
        const yaw = orientation(zone, i)
        shade(c, x + deskDepth * Math.sin(yaw), z + deskDepth * Math.cos(yaw), 1.14, 0.69, yaw)
      }
    shade(c, -8.49, -2, 1.86, 1)
    shade(c, -8.47, 3.45, 1.64, 2.09)
    shade(c, 8.67, 1.38, 1.36, 3.44)
    // Afternoon light through the steel sash windows.
    c.transform(1, 0, -0.42, 1, 0, 0)
    const sun = c.createLinearGradient(0, -5.5, 0, 4.5)
    sun.addColorStop(0, '#ffdc8c88')
    sun.addColorStop(1, '#ffd48b00')
    c.fillStyle = sun
    for (let i = 4; i < 11; i++)
      for (let j = 0; j < 5; j++) c.fillRect(i * 0.73, -5.5 + j * 2.03, 0.64, 1.92)
  })
  const deck = new T.Mesh(
    new T.PlaneGeometry(20, 12.5),
    new T.MeshStandardMaterial({ map, roughness: 0.92 }),
  )
  deck.rotation.x = -Math.PI / 2
  deck.position.set(0, -0.003, 0.75)
  deck.receiveShadow = true
  body.add(deck)
  box(body, 0x633829, 0, -0.27, 0.75, 20.04, 0.51, 12.54, 0.09)
  box(body, 0x2c252a, 0, -0.56, 0.75, 19.94, 0.16, 12.42, 0.067)
}
