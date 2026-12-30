import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type Parent = T.Object3D
type Finish = number | T.Material
export function group(p: Parent, x = 0, y = 0, z = 0, rotation = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  g.rotation.y = rotation
  p.add(g)
  return g
}
function mesh(
  p: Parent,
  geometry: T.BufferGeometry,
  finish: Finish,
  x: number,
  y: number,
  z: number,
) {
  const mat =
    typeof finish === 'number'
      ? new T.MeshStandardMaterial({ color: finish, roughness: 0.21, metalness: 0.63 })
      : finish
  const m = new T.Mesh(geometry, mat)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  p.add(m)
  return m
}
export function box(
  p: Parent,
  c: Finish,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  return mesh(p, r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), c, x, y, z)
}
export function cyl(
  p: Parent,
  c: Finish,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  rt = r,
) {
  return mesh(p, new T.CylinderGeometry(rt, r, h, 24), c, x, y, z)
}
export function oval(
  p: Parent,
  c: Finish,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  segments: [number, number] = [20, 14],
) {
  const m = mesh(p, new T.SphereGeometry(0.5, ...segments), c, x, y, z)
  m.scale.set(w, h, d)
  return m
}
export function pipe(p: Parent, c: Finish, points: number[][], r: number) {
  const curve = new T.CatmullRomCurve3(points.map((v) => new T.Vector3(...v)))
  return mesh(p, new T.TubeGeometry(curve, 32, r, 8), c, 0, 0, 0)
}
export function light(color: number) {
  return new T.MeshBasicMaterial({ color })
}
export function texture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}
// Batch opaque parts by finish, preserving moving assemblies and textured surfaces.
export function batch(root: T.Group) {
  // Small animated assemblies are built synchronously.
  for (const _step of batchSteps(root)) continue
}
export function* batchSteps(root: T.Group) {
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const solids: T.BufferGeometry[] = []
  const lights: T.BufferGeometry[] = []
  const alloy: T.BufferGeometry[] = []
  const enamel: T.BufferGeometry[] = []
  const parts: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial | T.MeshBasicMaterial>[] = []
  root.traverse((o) => {
    if (o instanceof T.Mesh && !o.material.map && !o.material.transparent) parts.push(o)
  })
  let processed = 0
  for (const o of parts) {
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry
    g.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) o.material.color.toArray(colors, i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    const pigment = o.material.color as T.Color
    const rgb = pigment.getHex()
    const collection =
      o.material instanceof T.MeshBasicMaterial
        ? lights
        : [0x43495a, 0x242936, 0x455461, 0x2a4d71].includes(rgb)
          ? alloy
          : Math.max(pigment.r, pigment.g, pigment.b) > 0.32 || rgb === 0x071321
            ? enamel
            : solids
    collection.push(g)
    if (++processed % 48 === 0) yield
  }
  for (const m of parts) {
    m.removeFromParent()
    m.geometry.dispose()
    ;(m.material as T.Material).dispose()
  }
  for (const list of [solids, lights, alloy, enamel]) {
    if (!list.length) continue
    const mat =
      list === lights
        ? new T.MeshBasicMaterial({ vertexColors: true })
        : list === alloy
          ? new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.73, roughness: 0.24 })
          : list === enamel
            ? new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.19, roughness: 0.22 })
            : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.37, metalness: 0.36 })
    const result = mesh(root, mergeGeometries(list)!, mat, 0, 0, 0)
    result.castShadow = result.receiveShadow = list !== lights
    list.forEach((g) => g.dispose())
    yield
  }
}

// Soft contact shadows keep very small raised components legible at overview scale.
export function contact(
  p: Parent,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  opacity = 0.74,
) {
  const map = texture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 64)
    g.addColorStop(0, '#000000ff')
    g.addColorStop(0.51, '#0000009a')
    g.addColorStop(1, '#00000000')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  })
  const shadow = new T.Mesh(
    new T.PlaneGeometry(w, d),
    new T.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(x, y, z)
  p.add(shadow)
}

// Corners follow a plan radius independent of the edge bevel. This allows
// thin sheets, like the balcony and canopy, to follow the same curved facade.
export function plate(
  parent: Parent,
  finish: Finish,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r: number,
) {
  const edge = Math.min(0.045, h * 0.29, r * 0.2)
  const a = w / 2 - edge,
    b = d / 2 - edge,
    R = Math.min(r - edge, a, b)
  const s = new T.Shape()
  s.moveTo(a - R, b)
  s.lineTo(-a + R, b)
  s.quadraticCurveTo(-a, b, -a, b - R)
  s.lineTo(-a, -b + R)
  s.quadraticCurveTo(-a, -b, -a + R, -b)
  s.lineTo(a - R, -b)
  s.quadraticCurveTo(a, -b, a, -b + R)
  s.lineTo(a, b - R)
  s.quadraticCurveTo(a, b, a - R, b)
  const depth = h - edge * 2
  const geometry = new T.ExtrudeGeometry(s, {
    depth,
    curveSegments: 7,
    bevelSize: edge,
    bevelThickness: edge,
    bevelSegments: 2,
  })
  geometry.translate(0, 0, -depth / 2).rotateX(-Math.PI / 2)
  return mesh(parent, geometry, finish, x, y, z)
}
export function turned(
  parent: Parent,
  finish: Finish,
  x: number,
  y: number,
  z: number,
  section: [number, number][],
) {
  const geometry = new T.LatheGeometry(
    section.map(([r, h]) => new T.Vector2(r, h)),
    36,
  )
  return mesh(parent, geometry, finish, x, y, z)
}
export function ring(
  parent: Parent,
  finish: Finish,
  x: number,
  y: number,
  z: number,
  r: number,
  gauge: number,
) {
  return mesh(parent, new T.TorusGeometry(r, gauge, 8, 40), finish, x, y, z)
}
