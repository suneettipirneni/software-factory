import {
  departments as rooms,
  center,
  seat,
  orientation,
  deskDepth,
  panelOffset,
  panelDepth,
} from './departments'
import { planning, lounge, sleepingCat } from './livingRooms'
import { canteen } from './canteen'
import { loft, windows } from './loft'
import { flooring } from './flooring'
import type * as T from 'three'
import { batchSteps, box, group, light, oval, plate, type Parent } from './parts'
import { desktop, amenities, mural, garland } from './officeDecor'
import { black, steel, trim, white } from './palette'

const finishes = {
  Planning: { accent: 0xe0b9fd },
  Testing: { accent: 0x57e8bf },
  Building: { accent: 0x63baff },
}

function workstation(body: Parent, zone: 'Testing' | 'Building', i: number) {
  const [x, , z] = seat(zone, i)
  const yaw = orientation(zone, i)
  const { accent } = finishes[zone]
  const desk = group(
    body,
    x + deskDepth * Math.sin(yaw),
    0.54,
    z + deskDepth * Math.cos(yaw),
    yaw + Math.PI,
  )
  const testing = zone === 'Testing'
  const oak = i % 4 < 2 ? 0xd69d63 : 0x945534
  plate(desk, testing ? 0x8dbbb5 : oak, 0, -0.046, 0, 1.327, 0.092, 0.74, 0.071)
  box(desk, trim, 0, -0.122, 0, 1.22, 0.055, 0.617)
  for (const px of [-0.54, 0.54]) {
    box(desk, testing ? white : 0x714434, px, -0.334, 0, 0.087, 0.413, 0.496)
    box(desk, black, px, -0.515, 0, 0.115, 0.05, 0.558)
  }
  if (testing && i % 3 === 1) {
    // Portable devices on a shared charging dock.
    plate(desk, trim, 0.05, 0.037, -0.117, 0.92, 0.072, 0.246, 0.042)
    for (const [j, width] of [0.188, 0.245, 0.19].entries()) {
      const height = width * 1.92
      const device = group(desk, (j - 1) * 0.282 + panelOffset(i), 0.063 + height / 2, -panelDepth)
      device.rotation.x = -0.21
      box(device, black, 0, 0, 0, width, height, 0.04, 0.019)
      box(
        device,
        light([0x627fbf, 0x188a78, 0xe86f54][j]),
        0,
        0,
        0.023,
        width - 0.025,
        height - 0.031,
        0.009,
      )
      for (let k = 0; k < 3; k++)
        box(device, light(0xffe8d3), 0, 0.052 - 0.056 * k, 0.03, width - 0.071, 0.027, 0.006)
    }
    desktop(desk, 5, accent)
    return
  }
  const variation = (i * 5 + rooms.indexOf(zone) * 3 + Math.floor(i / 4)) % 11
  const side = i % 2 ? 1 : -1
  const panel = group(desk, panelOffset(i), 0.325, -panelDepth, -0.1 + side * 0.05)
  panel.rotation.x = -0.19
  box(desk, trim, 0.12, 0.018, -0.13, 0.34, 0.03, 0.23)
  box(desk, steel, 0.12, 0.158, -0.172, 0.072, 0.27, 0.055)
  if (variation === 2 || variation === 5) panel.scale.set(0.86, 0.89, 1)
  if (variation === 6 || variation === 9) panel.scale.set(1.128, 1, 1)
  if (variation === 7) panel.scale.set(0.67, 1.19, 1)
  box(panel, variation % 3 === 1 ? 0xf3ded0 : black, 0, 0, 0, 0.875, 0.482, 0.064, 0.028)
  box(panel, light(0x142138), 0, 0, 0.034, 0.82, 0.423, 0.009)
  box(panel, light(accent), -0.374, 0, 0.041, 0.043, 0.41, 0.007)
  if (zone === 'Testing') {
    for (let j = 0; j < 11; j++) {
      const height = 0.05 + 0.175 * (0.5 + 0.5 * Math.sin(j * 1.2 + i))
      box(
        panel,
        light(j % 3 ? accent : 0x6496b3),
        -0.27 + j * 0.062,
        height / 2 - 0.143,
        0.042,
        0.039,
        height,
        0.006,
      )
    }
    box(panel, light(0x7494b1), 0, 0.148, 0.042, 0.56, 0.019, 0.006)
  } else {
    for (let j = 0; j < 6; j++) {
      const width = 0.154 + ((i * 7 + j * 11) % 17) * 0.019
      const start = -0.288 + (j % 3) * 0.045
      box(
        panel,
        light(j % 2 ? accent : 0x829ec4),
        start + width / 2,
        0.144 - j * 0.058,
        0.042,
        width,
        0.024,
        0.006,
      )
    }
  }
  box(desk, trim, 0, 0.018, 0.173, 0.545, 0.028, 0.186)
  for (let k = 0; k < 3; k++)
    box(desk, 0x9aa7bb, 0, 0.036, 0.113 + 0.054 * k, k === 2 ? 0.348 : 0.473, 0.009, 0.025)
  oval(desk, white, 0.371, 0.034, 0.18, 0.081, 0.069, 0.131, [8, 5])
  desktop(desk, variation, accent)
  if (!testing && i < 4) {
    const sticker = group(panel, 0.22, 0.025, -0.035)
    sticker.rotation.z = 0.16
    box(sticker, accent, 0, 0, 0, 0.154, 0.105, 0.009)
    box(sticker, 0xf6dfa1, 0.11, -0.071, 0, 0.061, 0.061, 0.009).rotation.z = 0.36
  }
}

function backdrop(body: Parent, zone: 'Planning' | 'Testing') {
  const [x] = center(zone)
  const { accent } = finishes[zone]
  const wall = group(body, x, 0, -5.18)
  box(wall, trim, 0, 1.21, 0, 6.73, 2.42, 0.25, 0.067)
  plate(wall, steel, 0, 2.413, 0.02, 6.764, 0.111, 0.477, 0.086)
  box(wall, light(accent), 0, 2.339, 0.246, 6.43, 0.037, 0.041)
  for (let i = 0; i < 34; i++)
    box(
      wall,
      zone === 'Planning' ? 0x966851 : steel,
      i * 0.19 - 3.135,
      1.2,
      0.142,
      0.13,
      2.24,
      0.057,
    )
  for (const side of [-1, 1]) {
    box(wall, black, side * 3.293, 1.19, 0.179, 0.147, 2.39, 0.15)
    box(wall, light(0xffebc6), side * 3.293, 1.54, 0.261, 0.038, 1.332, 0.022)
  }
  if (zone === 'Planning') {
    garland(wall)
    box(wall, steel, 0, 1.503, 0.208, 4.16, 1.339, 0.097, 0.046)
    box(wall, 0xe8e3d6, 0, 1.503, 0.266, 4.028, 1.21, 0.045)
    for (let j = 0; j < 5; j++) {
      const px = -1.543 + j * 0.77
      box(wall, trim, px, 1.94, 0.294, 0.44, 0.044, 0.014)
      for (let k = 0; k < 1 + ((j * 3) % 5); k++) {
        const note = box(
          wall,
          [0xe88d62, 0x9484de, 0x54b4aa, 0xeebe43][(j + k) % 4],
          px + ((k % 2) - 0.5) * 0.271,
          1.693 - 0.265 * Math.floor(k / 2),
          0.304,
          0.227,
          0.214,
          0.018,
        )
        note.rotation.z = 0.094 * Math.sin(j + k)
      }
    }
    for (const side of [-1, 1]) {
      box(wall, trim, side * 2.657, 0.459, 0.373, 0.928, 0.916, 0.534, 0.045)
      for (const y of [1.008, 1.571])
        box(wall, 0xcf9d73, side * 2.657, y, 0.329, 0.969, 0.068, 0.413)
      for (let i = 0; i < 5; i++)
        box(
          wall,
          i % 2 ? white : accent,
          side * (2.37 + 0.115 * i),
          1.242,
          0.317,
          0.091,
          0.4,
          0.253,
        )
    }
  } else {
    for (const side of [-1, 1])
      for (let i = 0; i < 2; i++) {
        const rack = group(wall, side * (1.904 + 0.839 * i), 0, 0.414)
        box(rack, black, 0, 1.104, 0, 0.8, 2.207, 0.555, 0.055)
        for (let j = 0; j < 10; j++) {
          box(rack, steel, 0, 0.195 + j * 0.199, 0.287, 0.681, 0.139, 0.052)
          box(
            rack,
            light(j % 4 ? accent : 0xffac66),
            -0.24,
            0.195 + j * 0.199,
            0.318,
            0.054,
            0.031,
            0.006,
          )
          box(rack, black, 0.089, 0.195 + j * 0.199, 0.318, 0.37, 0.058, 0.008)
        }
      }
    box(wall, black, 0, 1.45, 0.271, 2.8, 1.43, 0.173, 0.085)
    mural(wall)
  }
}

export function* campus(scene: T.Scene) {
  const body = group(scene)
  flooring(body)
  yield
  const back = group(scene)
  back.name = 'window-wall'
  windows(back)
  yield
  yield* loft(body)
  canteen(body)
  yield
  amenities(body)
  backdrop(back, 'Planning')
  planning(body)
  yield
  backdrop(back, 'Testing')
  lounge(body)
  yield
  for (const zone of ['Testing', 'Building'] as const) {
    for (let i = 0; i < 8; i++) {
      workstation(body, zone, i)
      if (i % 4 === 3) yield
    }
  }
  yield* batchSteps(back)
  yield* batchSteps(body)
  return sleepingCat(scene)
}
