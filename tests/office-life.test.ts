import assert from 'node:assert/strict'
import { test } from 'node:test'
import { staffProject } from '../shared/production/staffing.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import {
  floorPeople,
  departments,
  workstation,
  type FloorPerson,
  seat,
  orientation,
  deskDepth,
} from '../src/floor/departments.ts'
import { openLibrary } from '../src/workspace/agentProfiles.ts'
import { officeLife, excursionPose } from '../src/floor/officeLife.ts'
import { along, officeRoute } from '../src/floor/officeRoutes.ts'

const agents = openLibrary()
const available = floorPeople(agents, [], [], [])
const crew = staffProject(agents, 'build a booking web app', [])
const run = {
  id: 'studio',
  phase: 'building',
  crew,
  turn: { kind: 'building', agents: [crew.builders[1].id] },
} as Ticket

function advance(office: ReturnType<typeof officeLife>, people: FloorPerson[], seconds: number) {
  for (let i = 0; i < seconds * 30; i++) office.step(people, 1 / 30)
  return [...office.actors.values()]
}

test('all 32 seats have reversible routes through the aisles clear of work surfaces', () => {
  const desks = (['Testing', 'Building'] as const).flatMap((zone) =>
    Array.from({ length: 8 }, (_, slot) => {
      const [x, , z] = seat(zone, slot)
      const angle = orientation(zone, slot)
      const sin = Math.sin(angle),
        cos = Math.cos(angle)
      return { x: x + deskDepth * sin, z: z + deskDepth * cos, sin, cos }
    }),
  )
  for (const zone of departments)
    for (let index = 0; index < 8; index++) {
      const p = { zone, index }
      const [x, , z] = workstation(p)
      for (const activity of ['coffee', 'rally', 'meeting'] as const)
        for (let slot = 0; slot < (activity === 'coffee' ? 1 : 2); slot++) {
          const route = officeRoute(p, activity, slot)
          assert.deepEqual(route.path[0], [x, z])
          assert.ok(Number.isFinite(route.length) && route.length > 1)
          for (let d = 0; d <= route.length; d += 0.07) {
            const a = along(route, d, false)
            const b = along(route, d, true)
            assert.equal(a.x, b.x)
            assert.equal(a.z, b.z)
            assert.ok(a.x >= -9.5 && a.x <= 9.5 && a.z >= -4.7 && a.z < 6)
            for (const desk of desks) {
              const dx = a.x - desk.x,
                dz = a.z - desk.z
              assert.ok(
                Math.abs(dx * desk.cos - dz * desk.sin) > 0.68 ||
                  Math.abs(dx * desk.sin + dz * desk.cos) > 0.46,
                zone + ' ' + index + ' ' + activity + ' at ' + a.x + ',' + a.z,
              )
            }
            assert.ok(Math.abs(a.x + 3.4) > 1.91 || Math.abs(a.z + 2.32) > 0.9)
          }
        }
    }
})

test('idle people take turns, wait for a partner, freeze and head home when work arrives', () => {
  const office = officeLife()
  assert.equal(office.step(available, 0), undefined)
  assert.equal(office.actors.size, 0)
  const single = advance(office, available.slice(0, 1), 10)
  assert.equal(single[0].activity, 'coffee')
  const pair = officeLife()
  const early = advance(pair, available.slice(0, 2), 3)
  assert.equal(early.length, 2)
  assert.equal(pair.step(available.slice(0, 2), 0), undefined)
  const before = early.map(excursionPose)
  for (let i = 0; i < 30; i++) pair.step(available.slice(0, 2), 0)
  assert.deepEqual(early.map(excursionPose), before)
  const match = advance(pair, available.slice(0, 2), 10)
  assert.ok(match.every((p) => p.phase === 'visiting' && p.activity === 'rally'))
  assert.equal(match[0].seconds, match[1].seconds)
  const assigned = available.slice(0, 2)
  assigned[0] = { ...assigned[0], status: 'live' }
  assert.equal(pair.step(assigned, 0.01), undefined)
  assert.ok(match.every((p) => p.phase === 'returning'))
  assert.ok(advance(pair, assigned, 12).every((p) => p.id !== assigned[0].agent.id))
})

test('only the active slot is live and only managers sharing a running ticket meet', () => {
  const office = officeLife()
  const team = floorPeople(agents, [], [run], [])
  assert.deepEqual(
    team.filter((p) => p.status === 'live').map((p) => p.agent.id),
    [crew.builders[1].id],
  )
  const trips = advance(office, team, 14)
  const meeting = trips.filter((p) => p.activity === 'meeting')
  assert.equal(meeting.length, 2)
  for (const p of meeting) {
    assert.equal(p.phase, 'visiting')
    assert.ok([crew.delivery, crew.quality, crew.lead].some((member) => member?.id === p.id))
    assert.ok(excursionPose(p).stool > 0.99)
  }
  assert.ok(
    trips
      .filter((p) => p.activity !== 'meeting')
      .every((p) => team.find((m) => m.agent.id === p.id)?.status === 'available'),
  )
  const changed = floorPeople(agents, [], [{ ...run, phase: 'queued' }], [])
  office.step(changed, 0.02)
  assert.ok(meeting.every((p) => p.phase === 'returning'))
  assert.ok(advance(office, changed, 25).every((p) => p.activity !== 'meeting'))
  assert.ok(!changed.some((p) => p.status === 'live'))
})

test('removal ends a game, releases the reservation and never recruits the inspected person', () => {
  const office = officeLife()
  const party = advance(office, available, 9)
  const [a, b] = party.filter((p) => p.activity === 'rally')
  const left = available.filter((p) => p.agent.id !== a.id)
  assert.equal(office.step(left, 0.1), undefined)
  assert.equal(office.actors.has(a.id), false)
  assert.equal(office.actors.get(b.id)?.phase, 'returning')
  const seen = new Set<string>()
  for (let i = 0; i < 1600; i++) {
    office.step(left, 0.1, a.id)
    for (const id of office.actors.keys()) seen.add(id)
  }
  assert.ok(seen.size > 8)
  const pinned = officeLife()
  for (let i = 0; i < 400; i++) {
    pinned.step(available, 0.1, b.id)
    assert.equal(pinned.actors.has(b.id), false)
  }
})

test('staggered departures keep travelers clear on the shared aisle', () => {
  const team = floorPeople(agents, [], [run], [])
  const office = officeLife()
  for (let i = 0; i < 3000; i++) {
    office.step(team, 0.05)
    const positions = [...office.actors.values()].map(excursionPose)
    positions.forEach((p, index) => {
      for (const other of positions.slice(index + 1))
        assert.ok(Math.hypot(other.x - p.x, other.z - p.z) > 0.65)
    })
  }
})

test('engineers on linked live sessions meet, isolated reviewers and paused sessions do not', () => {
  const team = available.filter((p) => p.zone === 'Building').slice(0, 2)
  const tasks = team.map(
    ({ agent }, index) =>
      ({
        id: 20 + index,
        repo: 'project',
        profileId: agent.id,
        stage: 'Building',
        following: true,
        parent: index ? 20 : undefined,
      }) as FloorPerson['tasks'][number],
  )
  const office = officeLife()
  const pair = advance(office, floorPeople(agents, tasks, [], []), 16).filter(
    (p) => p.activity === 'meeting',
  )
  assert.equal(pair.length, 2)
  assert.ok(pair.every((p) => p.phase === 'visiting'))
  for (const change of [
    { paused: true },
    { stage: 'Review' as const },
    { repo: 'other' },
    { parent: 42 },
  ]) {
    const separate = floorPeople(agents, [tasks[0], { ...tasks[1], ...change }], [], [])
    assert.ok(advance(officeLife(), separate, 12).every((p) => p.activity !== 'meeting'))
  }
})
