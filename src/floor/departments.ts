import type { Issue } from '../../shared/board.ts'
import type { RecordItem } from '../../shared/contracts.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import { teamMembers } from '../../shared/production/staffing.ts'
import { agentRole, belongsTo } from '../tasks/identity.ts'
import type { Task } from '../tasks/types.ts'

export const departments = ['Planning', 'Building', 'Testing', 'Review'] as const
export type Department = (typeof departments)[number]
export const departmentNames = {
  Planning: 'Management',
  Building: 'Engineering',
  Testing: 'QA lab',
  Review: 'Code review',
}
export const departmentColors = {
  Planning: '#c5abff',
  Building: '#75bcff',
  Testing: '#61e4bc',
  Review: '#ffc47b',
}
const departmentByRole = {
  Lead: 'Planning',
  Builder: 'Building',
  Tester: 'Testing',
  Reviewer: 'Review',
} as const
export const seatsPerZone = 8
type Point = [number, number, number]
export function center(zone: Department): Point {
  return [
    zone === 'Planning' || zone === 'Building' ? -3.4 : 3.4,
    0,
    zone === 'Planning' || zone === 'Testing' ? -2.55 : 2.55,
  ]
}
// Coordinates are relative to each room. The local +Z axis points from the
// seat to the work surface. Furniture and people share these transforms.
type Spot = [x: number, z: number, yaw: number]
export const pods = [
  { x: -1.57, z: 0.38, yaw: 0.15 },
  { x: 1.55, z: -0.2, yaw: -0.18 },
]
function podSeat(slot: number): Spot {
  const { x, z, yaw } = pods[Math.floor(slot / 2) % 2]
  const dx = slot % 2 ? 0.68 : -0.68
  const dz = slot < 4 ? -1.12 : 1.12
  return [
    x + dx * Math.cos(yaw) + dz * Math.sin(yaw),
    z + dz * Math.cos(yaw) - dx * Math.sin(yaw),
    yaw + (slot < 4 ? 0 : Math.PI),
  ]
}
const spots: Record<Department, Spot[]> = {
  Planning: [
    [-1.25, -1.14, 0.12],
    [0, -1.14, 0],
    [1.25, -1.14, -0.36],
    [-1.25, 1.6, Math.PI - 0.42],
    [0, 1.6, Math.PI + 0.17],
    [1.25, 1.6, Math.PI + 0.04],
    [-2.32, 0.23, Math.PI / 2],
    [2.32, 0.23, -Math.PI / 2],
  ],
  Building: Array.from({ length: 8 }, (_, i) => podSeat(i)),
  Testing: [
    [-1.95, -0.67, Math.PI],
    [-0.62, -0.67, Math.PI],
    [0.71, -0.67, Math.PI],
    [2.04, -0.67, Math.PI],
    [2.08, 0.55, Math.PI / 2],
    [2.08, 1.88, Math.PI / 2],
    [-2.03, 1.68, Math.PI],
    [-0.7, 1.68, Math.PI],
  ],
  Review: [
    [-1.45, -1.38, 0.62],
    [-0.28, -1.38, 0.14],
    [0.89, -1.38, -0.16],
    [2.06, -1.38, -0.79],
    [-2.15, -0.21, 1.44],
    [-2.15, 0.97, 1.96],
    [-0.73, 1.58, Math.PI - 0.04],
    [0.97, 1.58, Math.PI + 0.48],
  ],
}
const fillingOrder = {
  Planning: [0, 4, 6, 2, 3, 7, 1, 5],
  Review: [0, 2, 5, 6, 3, 7, 4, 1],
  Building: [1, 5, 2, 6, 0, 4, 3, 7],
  Testing: [0, 4, 7, 2, 5, 1, 6, 3],
}
export function seat(zone: Department, slot: number): Point {
  const [x, , z] = center(zone)
  const [dx, dz] = spots[zone][slot % seatsPerZone]
  return [x + dx, 0, z + dz]
}
export function orientation(zone: Department, slot: number) {
  return spots[zone][slot % seatsPerZone][2]
}
export function deskIndex(zone: Department, index: number) {
  return fillingOrder[zone][index % seatsPerZone]
}
export function workstation(person: Pick<FloorPerson, 'zone' | 'index'>): Point {
  return seat(person.zone, deskIndex(person.zone, person.index))
}
export const deskDepth = 0.72
export const panelDepth = 0.135
export const panelOffset = (slot: number) => (slot % 2 ? 0.17 : 0.07)
export function facing(zone: Department, index: number) {
  const slot = deskIndex(zone, index)
  const yaw = orientation(zone, slot)
  if (zone === 'Review' || zone === 'Planning') return yaw
  return yaw - Math.atan2(panelOffset(slot), deskDepth + panelDepth)
}

export type FloorPerson = {
  agent: RecordItem
  zone: Department
  index: number
  status: 'available' | 'assigned' | 'live' | 'review'
  tasks: Task[]
  tickets: Ticket[]
  issues: Issue[]
}

function activeTurn(ticket: Ticket, id: string) {
  if (ticket.phase !== 'researching' && ticket.phase !== 'building') return false
  if (ticket.turn) return ticket.turn.agents.includes(id)
  // Older projects may have a named browser session without a turn record.
  const { qaBrowser, crew } = ticket
  return (
    !!qaBrowser?.live && !!crew?.reviewers.some((p) => p.id === id && p.name === qaBrowser.tester)
  )
}

// One body per profile. Active turns, pending decisions and planned assignments
// are different states. Reordering work must never move a person's seat.
export function floorPeople(
  agents: RecordItem[],
  tasks: Task[],
  tickets: Ticket[],
  issues: Issue[],
): FloorPerson[] {
  const next = { Planning: 0, Building: 0, Testing: 0, Review: 0 }
  const open = tickets.filter(
    (t) => !['landed', 'rejected', 'returned', 'cancelled'].includes(t.phase),
  )
  return agents
    .filter((a) => a.kind === 'Agents')
    .map((agent) => {
      const zone = departmentByRole[agentRole(agent)]
      const sessions = tasks.filter((t) => t.stage !== 'Done' && belongsTo(t, agent))
      const work = open.filter((t) => teamMembers(t.crew).some((p) => p.id === agent.id))
      const owned = issues.filter((i) => i.assignee === agent.id && i.column !== 'done')
      const live =
        sessions.some((t) => t.following && !t.paused) || work.some((t) => activeTurn(t, agent.id))
      const review =
        sessions.some((t) => t.stage === 'Review') ||
        work.some((t) => !!t.approval || t.phase === 'decision' || t.phase === 'choice') ||
        owned.some((i) => i.column === 'review')
      const assigned = sessions.length || work.length || owned.length
      return {
        agent,
        zone,
        index: next[zone]++,
        tasks: sessions,
        tickets: work,
        issues: owned,
        status: live ? 'live' : review ? 'review' : assigned ? 'assigned' : 'available',
      }
    })
}

export type FloorFocus =
  | { kind: 'home' }
  | { kind: 'zone'; zone: Department; page: number }
  | { kind: 'person'; id: string }
export function resolveFocus(focus: FloorFocus, people: FloorPerson[]) {
  const person = focus.kind === 'person' ? people.find((p) => p.agent.id === focus.id) : undefined
  const zone = focus.kind === 'zone' ? focus.zone : person?.zone
  const team = zone ? people.filter((p) => p.zone === zone) : []
  const pages = Math.max(1, Math.ceil(team.length / seatsPerZone))
  const page = person
    ? Math.floor(person.index / seatsPerZone)
    : focus.kind === 'zone'
      ? Math.max(0, Math.min(pages - 1, focus.page))
      : 0
  const visible = people.filter(
    (p) => Math.floor(p.index / seatsPerZone) === (zone === p.zone ? page : 0),
  )
  return { person, zone, team, pages, page, visible }
}
