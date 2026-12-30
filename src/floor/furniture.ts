import { consoleBay } from './machinery'
import {
  box,
  cyl,
  plate,
  oval,
  ring,
  turned,
  group,
  light,
  contact,
  pipe,
  type Parent,
} from './parts'
import { black, steel, trim, white, cyan, yellow } from './palette'
import { display, sign } from './stations'

const silver = 0x788591
export function desk(p: Parent, x: number, z: number, bay?: number) {
  const g = group(p, x, 0, z)
  contact(g, 0, 0.023, 0, 3.13, 2.04)
  if (bay !== undefined) consoleBay(g, bay)
  else {
    // Two cantilever legs, the cable tray, two-tier laminate and a hanging drawer.
    for (const side of [-1, 1]) {
      const sx = side * 0.779
      plate(g, trim, sx, 0.063, 0, 0.318, 0.105, 0.921, 0.15)
      cyl(g, steel, sx, 0.34, -0.173, 0.096, 0.59)
      cyl(g, silver, sx, 0.601, -0.173, 0.073, 0.241)
      plate(g, trim, sx, 0.673, 0, 0.212, 0.096, 0.873, 0.101)
    }
    box(g, black, 0, 0.527, -0.35, 1.746, 0.193, 0.179, 0.052)
  }
  plate(g, trim, 0, 0.713, 0, 2.232, 0.116, 1.05, 0.284)
  plate(g, 0x556075, 0, 0.79, 0, 2.253, 0.068, 1.061, 0.288)
  if (bay === undefined) {
    plate(g, black, 0.548, 0.575, 0.18, 0.611, 0.235, 0.5, 0.082)
    box(g, silver, 0.548, 0.584, 0.43, 0.216, 0.048, 0.052, 0.019)
    box(g, light(0xb8bcff), -0.302, 0.715, 0.53, 1.127, 0.027, 0.017)
  }
  const monitor = group(g, bay === 2 ? 0.217 : -0.272, 0.823, -0.182, bay === 2 ? -0.127 : 0.127)
  plate(monitor, black, 0, 0.019, 0, 0.581, 0.047, 0.314, 0.14)
  cyl(monitor, silver, 0, 0.207, 0, 0.056, 0.421)
  const screen = group(monitor, 0, 0.492, 0.055)
  screen.rotation.x = -0.231
  display(screen, 0, 0, 0, 1.103, 0.648)
  box(screen, cyan, 0.421, -0.294, 0.049, 0.052, 0.011, 0.015)
  const board = group(g, -0.203, 0.858, 0.27, -0.06)
  plate(board, black, 0, 0, 0, 0.769, 0.055, 0.328, 0.057)
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 9; i++)
      box(
        board,
        j === 0 && i === 0 ? yellow : steel,
        (i - 4) * 0.078,
        0.034,
        (j - 1) * 0.082,
        0.062,
        0.025,
        0.065,
      )
  oval(g, black, 0.356, 0.858, 0.262, 0.175, 0.109, 0.241)
  if (bay !== undefined) return
  const mug = group(g, 0.765, 0.823, 0.027, 0.421)
  turned(mug, white, 0, 0, 0, [
    [0, 0],
    [0.077, 0],
    [0.096, 0.025],
    [0.102, 0.229],
    [0.086, 0.229],
    [0.073, 0.047],
    [0, 0.047],
  ])
  cyl(mug, 0x2d190e, 0, 0.189, 0, 0.084, 0.005)
  ring(mug, white, 0.109, 0.123, 0, 0.069, 0.015)
  // The task light is attached to the back edge instead of floating over the desk.
  const lamp = group(g, -0.919, 0.819, -0.236)
  cyl(lamp, steel, 0, 0.034, 0, 0.113, 0.07)
  pipe(
    lamp,
    silver,
    [
      [0, 0.052, 0],
      [-0.029, 0.708, 0],
      [0, 0.842, 0],
      [0.299, 0.95, 0],
    ],
    0.024,
  )
  const shade = group(lamp, 0.33, 0.93, 0)
  shade.rotation.z = 0.219
  cyl(shade, trim, 0, 0, 0, 0.157, 0.133, 0.068)
  cyl(shade, light(0xffe4b8), 0, -0.069, 0, 0.134, 0.018)
}
export function feedback(parent: Parent, factory = false) {
  const g = group(parent, -3.83, 0, 4.14)
  const red = 0xb73846
  contact(g, 0, 0.025, 0, 2.49, 1.86)
  plate(g, black, 0, 0.127, 0, 1.521, 0.227, 1.105, 0.31)
  plate(g, factory ? trim : red, 0, 0.578, 0, 1.492, 0.81, 1.051, 0.305)
  plate(g, trim, 0, 0.97, 0, 1.501, 0.109, 1.055, 0.303)
  plate(g, red, 0, 1.143, 0, 1.541, 0.284, 1.111, 0.329)
  plate(g, black, 0, 1.289, 0, 0.963, 0.034, 0.143, 0.077)
  if (factory) {
    for (const side of [-1, 1]) {
      box(g, silver, side * 0.588, 0.582, 0.483, 0.068, 0.74, 0.056)
      box(g, black, side * 0.741, 0.562, 0, 0.046, 0.54, 0.363)
      for (let i = 0; i < 5; i++)
        box(g, steel, side * 0.773, 0.38 + i * 0.09, 0, 0.027, 0.046, 0.287)
    }
    box(g, red, 0, 0.314, 0.531, 0.837, 0.042, 0.021)
  }
  // Small envelope passing through the hopper.
  const envelope = group(g, 0, 1.346, 0, -0.033)
  envelope.rotation.x = 0.173
  box(envelope, 0xe4ddca, 0, 0, 0, 0.691, 0.382, 0.041, 0.02)
  for (const side of [-1, 1])
    box(envelope, 0x80818b, 0.148 * side, 0.067, 0.022, 0.355, 0.021, 0.009).rotation.z =
      side * 0.47
  box(g, light(0xff9e8d), 0, 0.973, 0.531, 0.852, 0.043, 0.013)
  sign(g, 'FEEDBACK', 0, 0.712, 0.529, 1.012, 0.206)
  box(g, trim, 0, 0.425, 0.537, 0.657, 0.072, 0.042, 0.021)
}
export function conference(p: Parent, factory = false) {
  const g = group(p, 3.874, 0.035, 4.173)
  contact(g, 0, 0.008, 0, 4.799, 2.284)
  if (factory) {
    for (const x of [-0.884, 0.884]) {
      contact(g, x, 0.012, 0, 1.63, 1.62, 0.93)
      cyl(g, black, x, 0.29, 0, 0.21, 0.254)
      cyl(g, light(0xfbc680), x, 0.32, 0, 0.214, 0.036)
    }
    for (let i = 0; i < 24; i++) {
      const dial = group(g, 0, 0.734, 0, (Math.PI * i) / 12)
      box(
        dial,
        i % 6 === 0 ? light(0xffbd78) : steel,
        0,
        0,
        0.526,
        0.026,
        0.015,
        i % 6 === 0 ? 0.114 : 0.064,
      )
    }
  }
  for (const x of [-0.884, 0.884]) {
    turned(g, steel, x, 0, 0, [
      [0.402, 0.01],
      [0.402, 0.073],
      [0.217, 0.116],
      [0.128, 0.18],
      [0.128, 0.492],
      [0.284, 0.553],
    ])
  }
  plate(g, black, 0, 0.522, 0, 3.031, 0.187, 1.364, 0.678)
  plate(g, light(0x7bdbe6), 0, 0.571, 0, 3.044, 0.053, 1.371, 0.68)
  plate(g, steel, 0, 0.64, 0, 3.137, 0.114, 1.428, 0.714)
  plate(g, 0x132937, 0, 0.703, 0, 2.974, 0.033, 1.288, 0.636)
  for (const side of [-1, 1]) {
    const pad = group(g, side * 0.895, 0.736, 0.008, side * 0.283)
    plate(pad, black, 0, 0, 0, 0.632, 0.036, 0.81, 0.108)
    for (let j = 0; j < 5; j++)
      box(
        pad,
        j % 3 === 0 ? cyan : light(0x5697bc),
        0,
        0.022,
        j * 0.119 - 0.247,
        0.42 * (1 - 0.116 * (j % 3)),
        0.012,
        0.038,
      )
  }
  for (const radius of [0.318, 0.442])
    ring(g, cyan, 0, 0.733, 0, radius, 0.015).rotation.x = Math.PI / 2
  cyl(g, trim, 0, 0.738, 0, 0.28, 0.052)
  cyl(g, light(0x729ed7), 0, 0.766, 0, 0.189, 0.016)
}
