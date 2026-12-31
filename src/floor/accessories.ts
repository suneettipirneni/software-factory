import { Group } from 'three'
import { batch, box, cyl, oval, pipe, plate } from './parts'
import { trim, white } from './palette'

// Personal effects stay attached to the head through nods and greetings.
// The profile supplies a stable seed, independent of the current task.
export function headwear(seed: number) {
  const hat = new Group()
  const fabric = [0xe35739, 0xefac32, 0x6b60c1, 0x398ec0, 0x188671, 0xe27895, 0x27365b][seed % 7]
  switch (seed % 6) {
    case 0:
      oval(hat, fabric, 0, 0.299, -0.02, 0.887, 0.504, 0.722)
      plate(hat, fabric, 0, 0.289, 0, 0.934, 0.131, 0.739, 0.303)
      box(hat, 0xffd5a2, 0.166, 0.299, 0.364, 0.106, 0.081, 0.019)
      oval(hat, white, -0.066, 0.554, 0, 0.192, 0.17, 0.19, [12, 8])
      break
    case 1:
      pipe(
        hat,
        trim,
        [
          [-0.493, 0, -0.063],
          [-0.417, 0.296, -0.063],
          [0, 0.392, -0.063],
          [0.417, 0.296, -0.063],
          [0.493, 0, -0.063],
        ],
        0.054,
      )
      for (const s of [-1, 1]) {
        cyl(hat, trim, 0.487 * s, 0, -0.051, 0.209, 0.093).rotation.z = Math.PI / 2
        cyl(hat, fabric, 0.551 * s, 0, -0.051, 0.184, 0.105).rotation.z = Math.PI / 2
        cyl(hat, white, 0.606 * s, 0, -0.051, 0.084, 0.008).rotation.z = Math.PI / 2
      }
      break
    case 2:
      cyl(hat, 0x447e45, 0, 0.393, 0, 0.024, 0.19)
      for (const s of [-1, 1])
        oval(
          hat,
          s > 0 ? 0x86c642 : 0x3b9552,
          s * 0.124,
          0.517,
          0,
          0.313,
          0.106,
          0.19,
          [10, 6],
        ).rotation.z = s * 0.47
      break
    case 3:
      for (const s of [-1, 1]) {
        cyl(hat, fabric, 0.302 * s, 0.353, -0.069, 0.137, 0.298, 0.015).rotation.z = -s * 0.36
        oval(hat, 0xffad8d, 0.31 * s, 0.348, 0.008, 0.099, 0.136, 0.037).rotation.z = -s * 0.36
      }
      break
    case 4:
      oval(hat, fabric, 0, 0.261, -0.01, 0.927, 0.416, 0.715)
      plate(hat, fabric, 0, 0.27, 0.289, 0.87, 0.051, 0.511, 0.23)
      oval(hat, white, 0, 0.465, -0.012, 0.104, 0.044, 0.093)
      box(hat, white, 0, 0.35, 0.302, 0.129, 0.096, 0.04, 0.019)
      break
    default:
      // Leave the ceramic shell visible on some teammates.
      return hat
  }
  batch(hat)
  return hat
}
