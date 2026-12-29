import { box, cyl, oval, group, batch, light, contact, plate, ring, type Parent } from './parts'
import { steel, black, trim, white, yellow, oak, cyan, type Skin } from './palette'
export function worker(parent: Parent, color: number, hat: Skin = 'Factory') {
  const root = group(parent)
  const suit = group(root)
  // Nested shoulder hubs, rubber boots and a ceramic housing. Tilt the
  // visor up so the expression is visible from the default vantage point.
  for (const side of [-1, 1]) {
    box(suit, black, side * 0.152, 0.107, 0.014, 0.257, 0.202, 0.36, 0.097)
    box(suit, trim, side * 0.152, 0.056, 0.014, 0.267, 0.101, 0.368, 0.05)
    const arm = group(root, side * 0.335, 0.477, 0)
    arm.name = side === 1 ? 'wave' : 'rest'
    arm.rotation.z = 0.22 * side
    oval(arm, black, 0, -0.02, 0, 0.198, 0.22, 0.22)
    oval(arm, color, 0, -0.09, 0, 0.196, 0.288, 0.275)
    oval(arm, trim, 0, -0.217, 0.026, 0.16, 0.178, 0.188)
  }
  box(suit, black, 0, 0.391, 0, 0.56, 0.489, 0.444, 0.157)
  box(suit, color, 0, 0.427, 0.024, 0.583, 0.338, 0.466, 0.144)
  box(suit, black, 0, 0.43, 0.254, 0.287, 0.141, 0.046, 0.022)
  box(suit, cyan, 0, 0.432, 0.278, 0.15, 0.042, 0.01)
  cyl(suit, trim, 0, 0.608, 0, 0.173, 0.131)
  const head = group(root, 0, 0.904, 0)
  head.name = 'head'
  head.rotation.x = -0.254
  box(head, white, 0, 0, 0, 0.885, 0.626, 0.685, 0.206)
  box(head, steel, 0, 0, 0.196, 0.842, 0.549, 0.342, 0.169)
  box(head, 0x071321, 0, 0, 0.212, 0.822, 0.527, 0.345, 0.17)
  for (const side of [-1, 1]) {
    cyl(head, color, side * 0.439, 0, -0.048, 0.177, 0.098).rotation.z = Math.PI / 2
    cyl(head, black, side * 0.495, 0, -0.048, 0.122, 0.028).rotation.z = Math.PI / 2
    cyl(head, cyan, side * 0.512, 0, -0.048, 0.079, 0.012).rotation.z = Math.PI / 2
  }
  const cap = group(head, 0, -0.785, 0)
  if (hat === 'Kitchen') {
    cyl(cap, white, 0, 1.09, 0, 0.231, 0.24)
    for (const x of [-0.164, 0, 0.164]) oval(cap, white, x, 1.25, 0, 0.344, 0.271, 0.48)
  } else if (hat === 'Studio') {
    cyl(cap, black, 0, 1.08, 0, 0.3, 0.25)
    cyl(cap, yellow, 0, 1.031, 0, 0.366, 0.043)
  } else if (hat === 'Factory') {
    oval(cap, color, 0, 1.02, 0, 0.94, 0.469, 0.732)
    box(cap, color, 0, 1.028, 0.135, 0.94, 0.077, 0.638, 0.038)
    oval(cap, color, 0, 1.159, 0, 0.137, 0.223, 0.542)
    box(cap, white, 0, 1.155, 0.279, 0.123, 0.103, 0.048, 0.023)
  }
  // Rear power pack stays legible when the camera orbits behind the worker.
  box(suit, trim, 0, 0.328, -0.212, 0.324, 0.278, 0.131, 0.035)
  box(suit, cyan, 0, 0.38, -0.281, 0.177, 0.046, 0.017)
  batch(suit)
  batch(head)
  const eyes = group(head, 0, 0.006, 0.385)
  eyes.name = 'eyes'
  for (const side of [-1, 1]) box(eyes, cyan, side * 0.171, 0, 0, 0.076, 0.189, 0.031, 0.015)
  batch(eyes)
  contact(root, 0, 0.028, 0, 1.55, 1.21, 0.97)
  return root
}
export function lift(p: Parent) {
  const g = group(p)
  plate(g, black, 0, 0.252, 0, 1.074, 0.283, 1.53, 0.247)
  plate(g, yellow, 0, 0.489, 0, 1.131, 0.277, 1.563, 0.317)
  plate(g, trim, 0, 0.638, -0.082, 0.931, 0.059, 1.165, 0.156)
  plate(g, yellow, 0, 0.755, -0.577, 0.928, 0.408, 0.391, 0.18)
  plate(g, black, 0, 0.972, -0.577, 0.934, 0.053, 0.41, 0.18)
  box(g, black, 0, 0.831, 0.366, 0.053, 0.414, 0.054).rotation.x = 0.379
  ring(g, trim, 0, 1.033, 0.382, 0.153, 0.029).rotation.x = 0.96
  for (const x of [-0.497, 0.497]) {
    for (const z of [-0.46, 0.459]) {
      cyl(g, black, x, 0.282, z, 0.266, 0.189).rotation.z = Math.PI / 2
      ring(g, trim, x * 1.086, 0.282, z, 0.213, 0.068).rotation.y = Math.PI / 2
      cyl(g, steel, x * 1.2, 0.264, z, 0.12, 0.021).rotation.z = Math.PI / 2
      box(g, black, x, 0.988, z, 0.074, 1.018, 0.074)
    }
    box(g, black, x, 1, 0.778, 0.095, 1.817, 0.095)
    box(g, trim, x, 0.187, 1.51, 0.09, 0.049, 1.55)
  }
  plate(g, yellow, 0, 1.516, 0, 1.218, 0.153, 1.347, 0.218)
  box(g, oak, 0, 0.256, 1.53, 1.168, 0.101, 1.02)
  box(g, 0xba9271, 0, 0.649, 1.54, 0.935, 0.68, 0.918, 0.026)
  for (const x of [-0.26, 0.26]) box(g, 0x503e33, x, 0.65, 1.539, 0.041, 0.696, 0.934)
  box(g, trim, 0, 1.595, 0, 0.44, 0.052, 0.651, 0.023)
  for (const offset of [-0.18, 0, 0.18]) box(g, black, 0, 1.627, offset, 0.355, 0.018, 0.077)
  for (const x of [-0.37, 0.37]) box(g, light(0xffddd0), x, 0.482, 0.744, 0.173, 0.102, 0.035)
  cyl(g, black, 0, 1.62, -0.456, 0.109, 0.088)
  cyl(g, light(0xff8a33), 0, 1.71, -0.456, 0.074, 0.105)
  batch(g)
  contact(g, 0, 0.046, 0.441, 2.06, 3.88)
  const driver = worker(g, yellow)
  driver.scale.setScalar(0.57)
  driver.position.y = 0.663
  return g
}
