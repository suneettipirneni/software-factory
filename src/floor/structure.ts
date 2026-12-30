import { box, group, light, pipe, plate, cyl, contact, type Parent } from './parts'
import { black, steel, trim } from './palette'

const nickel = 0x87949f
const brass = 0xb37e4b
const tungsten = light(0xffd49a)

// Sawtooth glasshouse with a sloping opaque back and recessed light wells.
export function clerestory(p: Parent) {
  const g = group(p, -0.566, 3.477, -0.129)
  plate(g, black, 0, 0.059, 0, 2.863, 0.116, 2.061, 0.181)
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.888
    const bay = group(g, x, 0, 0)
    const pane = group(bay, -0.072, 0.395, 0)
    pane.rotation.z = -0.617
    box(pane, steel, 0, 0, 0, 0.898, 0.084, 1.847)
    box(pane, 0x325773, 0, 0.049, 0, 0.742, 0.031, 1.714)
    for (let j = -2; j <= 2; j++) box(pane, trim, 0, 0.073, j * 0.327, 0.746, 0.019, 0.033)
    box(pane, nickel, -0.42, 0.026, 0, 0.096, 0.112, 1.924, 0.031)
    box(bay, trim, -0.42, 0.36, 0, 0.066, 0.549, 1.835)
    for (const side of [-1, 1]) {
      // Short stepped ribs close the triangular end without emissive spill.
      for (let j = 0; j < 7; j++) {
        const h = 0.443 - j * 0.064
        box(bay, 0x1b2733, -0.345 + j * 0.101, 0.115 + h / 2, side * 0.864, 0.103, h, 0.066)
      }
      box(pane, nickel, 0, 0.043, side * 0.914, 0.888, 0.063, 0.046)
      box(bay, tungsten, -0.12, 0.171, side * 0.905, 0.508, 0.034, 0.028)
    }
  }
  for (const side of [-1, 1]) {
    const pillar = group(p, side * 2.127, 1.565, 1.172)
    box(pillar, steel, 0, 0.773, 0, 0.209, 1.553, 0.277, 0.047)
    box(pillar, black, 0, 0.773, 0.136, 0.125, 1.419, 0.044)
    box(pillar, tungsten, 0, 0.773, 0.164, 0.043, 1.22, 0.016)
    box(pillar, nickel, -side * 0.221, 1.291, 0, 0.105, 0.669, 0.155).rotation.z = side * 0.758
    for (const y of [0.113, 1.426]) box(pillar, brass, 0, y, 0, 0.242, 0.101, 0.319)
  }
}

// Paired liquid return lines bridge the three separate compute cabinets.
export function cooling(p: Parent) {
  const g = group(p, 4.903, 0, -3.97)
  contact(g, 0, 0.018, 0, 4.31, 2.776, 0.93)
  for (const [index, z] of [-0.766, 0].entries()) {
    pipe(
      g,
      index ? brass : nickel,
      [
        [-1.55, 2.195, z],
        [-1.55, 2.646, z],
        [-1.422, 2.825, z],
        [0, 2.855, z],
        [1.422, 2.825, z],
        [1.55, 2.646, z],
        [1.55, 2.195, z],
      ],
      0.087,
    )
    for (const side of [-1, 1]) {
      cyl(g, trim, side * 1.55, 2.373, z, 0.126, 0.188)
      cyl(g, steel, side * 1.55, 2.499, z, 0.143, 0.071)
    }
    for (let j = -1; j < 2; j++) {
      cyl(g, trim, j * 1.113, 2.85, z, 0.119, 0.203).rotation.z = Math.PI / 2
      cyl(g, steel, j * 1.113, 2.554, z, 0.059, 0.711)
    }
  }
  for (const x of [-1.113, 0, 1.113]) {
    box(g, steel, x, 2.266, 0.938, 1.072, 0.14, 0.143, 0.03)
    for (const side of [-1, 1]) box(g, nickel, x + side * 0.474, 1.139, 0.941, 0.045, 2.119, 0.055)
  }
}

// A raised perimeter lip and modular, recessed maintenance slots along the
// front and starboard edges give the whole plinth a visible cross-section.
export function chassis(p: Parent) {
  for (const side of [-1, 1]) {
    const rail = group(p, 0, -0.395, side * 5.467, side === 1 ? 0 : Math.PI)
    box(rail, trim, 0, 0, 0, 13.074, 0.357, 0.083)
    box(rail, nickel, 0, 0.157, 0.05, 13.074, 0.043, 0.029)
    for (let i = -3; i <= 3; i++) {
      const x = i * 1.822
      box(rail, black, x, 0, 0.053, 1.731, 0.22, 0.044)
      if (i % 2 === 0)
        for (let j = -6; j <= 6; j++)
          box(rail, steel, x + j * 0.115, 0, 0.085, 0.05, 0.171, 0.033).rotation.z = -0.262
      else box(rail, tungsten, x, 0, 0.078, 1.412, 0.046, 0.021)
    }
    const guard = group(p, side * 6.837, 0, 0)
    box(guard, steel, 0, 0, 0, 0.132, 0.136, 10.016, 0.045)
    for (const z of [-4.68, -1.9, 0, 2.387, 4.68])
      box(guard, nickel, 0, 0.032, z, 0.214, 0.131, 0.199)
  }
}
