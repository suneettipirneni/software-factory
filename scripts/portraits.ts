// Static studio portraits share the floor's geometry helpers. Bake once instead of
// mounting a WebGL renderer for every row, card, message and menu.
import * as T from 'three'
import { group, box, cyl, oval, light, pipe } from '../src/floor/parts'
import { setupLighting } from '../src/floor/environment'
const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
renderer.setSize(360, 360)
const scene = new T.Scene()
setupLighting(scene)
const camera = new T.OrthographicCamera(-1.75, 1.75, 1.75, -1.75, 0.1, 80)
camera.position.set(4, 2.8, 10)
camera.lookAt(0, 0, 0)
const black = new T.MeshPhysicalMaterial({
  color: 0x070812,
  metalness: 0.45,
  roughness: 0.23,
  clearcoat: 0.9,
})
const chrome = new T.MeshStandardMaterial({ color: 0x999baa, metalness: 0.92, roughness: 0.2 })
const pearl = new T.MeshStandardMaterial({ color: 0xe4e8ff, roughness: 0.29, metalness: 0.33 })
function head(role: string, tint: number) {
  const body = group(scene, 0, -0.1, 0)
  body.rotation.z = -0.07
  const shell = new T.MeshPhysicalMaterial({
    color: tint,
    metalness: 0.34,
    roughness: 0.27,
    clearcoat: 1,
  })
  const eye = light(0xbfffff)
  const led = light(tint)
  box(body, role === 'reviewer' ? black : pearl, 0, 0, 0, 2.41, 1.93, 1.91, 0.62)
  box(body, chrome, 0, 0, 0.57, 2.32, 1.66, 0.92, 0.43)
  box(body, black, 0, 0, 0.61, 2.29, 1.6, 0.94, 0.42)
  for (const side of [-1, 1]) {
    box(body, eye, side * 0.412, 0.015, 1.093, 0.176, 0.446, 0.12, 0.06)
    for (const [offset, r, mat] of [
      [1.17, 0.475, black],
      [1.27, 0.39, shell],
      [1.365, 0.268, chrome],
      [1.39, 0.218, black],
      [1.4, 0.14, led],
    ] as const)
      cyl(body, mat, side * offset, -0.02, 0, r, 0.115).rotation.z = Math.PI / 2
    for (let n = 0; n < 3; n++)
      box(body, black, side * 1.206, -0.372 + n * 0.15, 0.462, 0.031, 0.044, 0.16, 0.014)
  }
  if (role === 'builder') {
    oval(body, shell, 0, 0.785, 0, 2.61, 1.03, 2.05)
    box(body, shell, 0, 0.799, 0.123, 2.68, 0.22, 2.304, 0.11)
    box(body, shell, 0, 1.073, 0, 0.35, 0.553, 1.65, 0.162)
    box(body, pearl, 0, 1.075, 0.83, 0.31, 0.227, 0.056, 0.023)
  } else if (role === 'reviewer') {
    box(body, shell, 0, 0.84, 0, 1.96, 0.4, 1.27, 0.16)
    box(body, black, 0, 0.98, 0, 1.93, 0.22, 1.32, 0.11)
    for (const i of [-1, 0, 1]) box(body, led, 0.32 * i, 1.1, 0, 0.18, 0.036, 0.72, 0.016)
    cyl(body, chrome, 1.08, 0.808, -0.27, 0.044, 1.009)
    oval(body, shell, 1.08, 1.32, -0.27, 0.314, 0.314, 0.314)
  } else if (role === 'tester') {
    pipe(
      body,
      shell,
      [
        [-1.29, 0, 0],
        [-1.22, 0.86, 0],
        [-0.92, 1.06, 0],
        [0, 1.125, 0],
        [0.92, 1.06, 0],
        [1.22, 0.86, 0],
        [1.29, 0, 0],
      ],
      0.115,
    )
    for (const i of [-1, 1])
      box(body, shell, i * 0.997, 0.602, 0.926, 0.217, 0.498, 0.225, 0.09).rotation.z = -i * 0.38
    pipe(
      body,
      chrome,
      [
        [1.45, 0, 0],
        [1.37, -0.436, 0.742],
        [1.04, -0.58, 1.117],
        [0.53, -0.59, 1.205],
      ],
      0.053,
    )
    box(body, shell, 0.495, -0.59, 1.21, 0.41, 0.21, 0.21, 0.092)
  } else {
    box(body, shell, 0, 0.895, 0, 1.85, 0.28, 1.4, 0.14)
    for (const i of [-1, 1]) {
      cyl(body, chrome, i * 0.636, 1.145, 0, 0.054, 0.525)
      oval(body, shell, i * 0.636, 1.39, 0, 0.304, 0.304, 0.304)
    }
  }
  return body
}
const models = { builder: 0x9c72ff, reviewer: 0xffb02f, tester: 0x26e6bf, lead: 0x579eff }
const output: Record<string, string> = {}
for (const [role, tint] of Object.entries(models)) {
  const rig = head(role, tint)
  renderer.render(scene, camera)
  output[role] = renderer.domElement.toDataURL('image/webp', 0.95).split(',')[1]
  scene.remove(rig)
}
Object.assign(window, { output })
