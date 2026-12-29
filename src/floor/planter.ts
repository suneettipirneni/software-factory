import * as T from 'three'
import { contact, cyl, group, type Parent } from './parts'

// Run a folded, tapered cross-section along a stem. Older outer leaves
// bow over the rim while the new growth at the center stands upright.
function frond(reach: number, height: number, twist: number) {
  const geo = new T.PlaneGeometry(1, 1, 8, 11)
  const points = geo.attributes.position
  for (let i = 0; i < points.count; i++) {
    const t = Math.floor(i / 9) / 11
    const phi = ((i % 9) * Math.PI) / 4
    const u = Math.max(0, (t - 0.11) / 0.89)
    const breadth = 0.009 + 0.1 * Math.pow(Math.sin(Math.PI * u), 0.8) * (1.25 - 0.55 * u)
    const across = breadth * Math.cos(phi)
    const fold = Math.abs(across) * 0.43 + 0.009 * Math.sin(phi)
    const angle = twist * t * t
    const radius = 0.044 + reach * t ** 1.46
    const lift = height * t + reach * 0.64 * Math.sin(t * Math.PI)
    const roll = 0.85 * t
    const x = across * Math.cos(roll) - fold * Math.sin(roll)
    const y = across * Math.sin(roll) + fold * Math.cos(roll)
    points.setXYZ(
      i,
      x * Math.cos(angle) + radius * Math.sin(angle),
      lift + y,
      radius * Math.cos(angle) - x * Math.sin(angle),
    )
  }
  geo.computeVertexNormals()
  return geo
}
export function planter(p: Parent, x: number, z: number) {
  const base = group(p, x, 0, z, x * 1.73)
  contact(base, 0, 0.03, 0, 0.99, 0.94)
  const profile = [
    [0, 0.036],
    [0.173, 0.036],
    [0.203, 0.05],
    [0.252, 0.115],
    [0.286, 0.206],
    [0.303, 0.341],
    [0.301, 0.37],
    [0.288, 0.381],
    [0.267, 0.379],
    [0.259, 0.36],
    [0.25, 0.29],
    [0, 0.29],
  ]
  base.add(
    new T.Mesh(
      new T.LatheGeometry(
        profile.map(([r, y]) => new T.Vector2(r, y)),
        32,
      ),
      new T.MeshStandardMaterial({ color: 0x939698 }),
    ),
  )
  cyl(base, 0x1a202a, 0, 0.046, 0, 0.192, 0.055)
  cyl(base, 0x281e1a, 0, 0.324, 0, 0.253, 0.05)
  const palette = [0x2b7158, 0x4b9362, 0x71ab67, 0x97bf67]
  for (let i = 0; i < 13; i++) {
    const age = i / 12
    const blade = new T.Mesh(
      frond(
        0.105 + age * 0.318,
        0.85 - 0.565 * age + 0.055 * Math.sin(i * 4 + x),
        0.23 * Math.cos(i * 2),
      ),
      new T.MeshStandardMaterial({ color: palette[Math.floor((1 - age) * 3.8)] }),
    )
    blade.position.y = 0.334
    blade.rotation.y = i * 2.39996
    base.add(blade)
  }
}
