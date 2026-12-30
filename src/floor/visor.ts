import { Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { group, texture, type Parent } from './parts'

// A bowed lens and a conforming display. Apply the same sag to the display
// grid as to the lens so the pixels stay on the glass during an orbit.
function sag(x: number, y: number) {
  // RoundedBoxGeometry has one flat quad across the center of each side.
  // Match its interpolated depth instead of floating above that quad.
  return 0.39 * Math.max(x * x, 0.236 ** 2) + 0.24 * Math.max(y * y, 0.0835 ** 2)
}
export function visor(head: Parent) {
  const glass = new RoundedBoxGeometry(0.826, 0.521, 0.355, 3, 0.177)
  const p = glass.attributes.position
  const normals = glass.attributes.normal
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i)
    p.setZ(i, p.getZ(i) - sag(x, y))
    // Transform the smooth bevel normals with the inverse transpose.
    const a = normals.getX(i) + 0.78 * x * normals.getZ(i)
    const b = normals.getY(i) + 0.48 * y * normals.getZ(i)
    const c = normals.getZ(i)
    const length = Math.hypot(a, b, c)
    normals.setXYZ(i, a / length, b / length, c / length)
  }
  const lens = new Mesh(
    glass,
    new MeshStandardMaterial({
      color: 0x010716,
      roughness: 0.18,
      metalness: 0.48,
      envMapIntensity: 0.34,
    }),
  )
  lens.position.z = 0.244
  head.add(lens)
  const eyes = group(head, 0, 0, 0.427)
  eyes.name = 'eyes'
  const map = texture(512, 256, (c) => {
    for (const x of [137, 375]) {
      const halo = c.createRadialGradient(x, 119, 7, x, 119, 99)
      halo.addColorStop(0, '#29eeff8c')
      halo.addColorStop(1, '#009aff00')
      c.fillStyle = halo
      c.fillRect(x - 100, 18, 200, 200)
      c.shadowColor = '#15eeff'
      c.shadowBlur = 15
      const iris = c.createLinearGradient(0, 62, 0, 183)
      iris.addColorStop(0, '#efffff')
      iris.addColorStop(1, '#44e6ff')
      c.fillStyle = iris
      c.beginPath()
      c.roundRect(x - 31, 54, 62, 132, 31)
      c.fill()
      c.shadowBlur = 0
    }
  })
  // The mouth has its own small display so eyelids can close independently.
  const mouth = new Mesh(
    new PlaneGeometry(0.114, 0.063),
    new MeshBasicMaterial({
      map: texture(96, 52, (c) => {
        c.lineWidth = 11
        c.lineCap = 'round'
        c.strokeStyle = '#a9fbff'
        c.beginPath()
        c.moveTo(16, 15)
        c.quadraticCurveTo(48, 49, 80, 15)
        c.stroke()
      }),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  mouth.name = 'mouth'
  mouth.position.set(0, -0.066, 0.427 - sag(0, 0.066))
  head.add(mouth)
  const screen = new PlaneGeometry(0.65, 0.325, 12, 6)
  const pixels = screen.attributes.position
  for (let i = 0; i < pixels.count; i++) pixels.setZ(i, -sag(pixels.getX(i), pixels.getY(i)))
  eyes.add(
    new Mesh(
      screen,
      new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
    ),
  )
}
