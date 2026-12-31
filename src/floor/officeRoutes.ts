import { deskIndex, workstation, type FloorPerson } from './departments.ts'

export type Activity = 'coffee' | 'rally' | 'meeting'
export const nook = { x: 8.22, z: 1.28, yaw: -0.68 }
export const pong = { x: -8.452, z: 3.62, yaw: -0.177 }
type Point = [x: number, z: number]
type Seat = Pick<FloorPerson, 'zone' | 'index'>

// The open strip between the four rooms connects the café to the window
// table. Depart through the aisle behind each row, never across a desk.
function aisle(person: Seat, east: boolean): Point[] {
  const { zone, index } = person
  const i = deskIndex(zone, index)
  const [x, , z] = workstation(person)
  const path: Point[] = [[x, z]]
  let exit = x
  if (zone === 'Planning') {
    if (i < 3) {
      const west = i === 0 || (i === 1 && !east)
      exit = west ? -6.44 : -0.32
      path.push(
        [x, -4.37],
        [west ? -4.96 : -1.84, -4.37],
        [west ? -5.53 : -1.27, -3.48],
        [exit, -3.17],
      )
    } else if (i >= 6) exit = i === 6 ? -6.44 : -0.32
    if (i >= 6) path.push([exit, z + 0.32])
    if (i === 2 || (i === 1 && east)) path.push([-0.47, -2.44])
  } else if (zone === 'Building' && i >= 4) {
    exit = east ? 0.21 : -6.71
    path.push([x, 5.04], [exit, 5.04])
  } else if (zone === 'Testing') {
    if (i < 4) {
      exit = i === 0 ? 0.52 : 4.24
      path.push([x, -2.42], [exit, -2.42])
    } else if (i === 4 || i === 5) {
      exit = 4.45
      path.push([exit, z])
    }
  } else if (zone === 'Review' && i >= 4) {
    exit = 0.23
    if (i >= 6) path.push([x, 4.97], [exit, 4.97])
    else path.push([exit, z])
  }
  path.push([exit, 0.03])
  return path
}

function across(x: number, z: number, angle: number, offset: number): Point {
  return [x + offset * Math.sin(angle), z + offset * Math.cos(angle)]
}

export function officeRoute(person: Seat, activity: Activity, slot: number) {
  const path = aisle(person, activity === 'meeting')
  let yaw: number
  if (activity === 'coffee') {
    path.push([-6.93, 0.02], [-7.34, -0.95])
    yaw = -1.04
  } else if (activity === 'rally') {
    if (slot === 0) path.push([-7.65, 0.17])
    else {
      // The south engineering row already opens onto the long side of the table.
      if (person.zone === 'Building' && deskIndex(person.zone, person.index) >= 4) path.pop()
      else path.push([-6.72, 0.29], [-6.72, 4.95])
      path.push([-7.65, 5.55])
    }
    path.push(across(pong.x, pong.z, pong.yaw, slot === 0 ? -2.06 : 2.06))
    yaw = pong.yaw + slot * Math.PI
  } else {
    path.push([7.07, 0.03])
    if (slot === 1) path.push([7.07, 1.44])
    path.push(across(nook.x, nook.z, nook.yaw, slot === 0 ? -1.03 : 1.03))
    yaw = nook.yaw + slot * Math.PI
  }
  const distances = [0]
  for (let i = 1; i < path.length; i++) {
    const [a, b] = path[i - 1]
    distances.push(distances[i - 1] + Math.hypot(path[i][0] - a, path[i][1] - b))
  }
  return { path, distances, length: distances.at(-1)!, yaw }
}

export function along(route: ReturnType<typeof officeRoute>, distance: number, returning: boolean) {
  const { path, distances } = route
  let i = 1
  while (i < path.length - 1 && distances[i] < distance) i++
  const [x, z] = path[i - 1]
  const dx = path[i][0] - x,
    dz = path[i][1] - z
  const ratio = (distance - distances[i - 1]) / (distances[i] - distances[i - 1])
  return {
    x: x + dx * ratio,
    z: z + dz * ratio,
    yaw: Math.atan2(dx, dz) + (returning ? Math.PI : 0),
  }
}
