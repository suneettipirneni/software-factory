import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openLibrary } from '../src/workspace/agentProfiles.ts'
import {
  departmentNames,
  departments,
  orientation,
  center,
  seat,
  deskIndex,
  facing,
  floorPeople,
  resolveFocus,
  workstation,
} from '../src/floor/departments.ts'
import { applyBoard, emptyBoard } from '../shared/board.ts'
import { staffProject } from '../shared/production/staffing.ts'
import type { Ticket } from '../shared/production/contracts.ts'

test('the default team has a unique place per specialist and faces each monitor', () => {
  const people = floorPeople(openLibrary(), [], [], [])
  assert.ok(people.length >= 20)
  const seats = resolveFocus({ kind: 'home' }, people).visible
  assert.equal(seats.length, people.length)
  assert.equal(new Set(seats.map((p) => workstation(p).join(','))).size, seats.length)
  const occupied: number[][] = []
  for (const zone of departments) {
    assert.ok(
      seats.some((p) => p.zone === zone),
      departmentNames[zone],
    )
    for (let i = 0; i < 8; i++) {
      const slot = deskIndex(zone, i)
      const [x, , z] = seat(zone, slot)
      for (const [a, b] of occupied)
        assert.ok(Math.hypot(x - a, z - b) > 0.96, zone + ' chair clearance ' + slot)
      occupied.push([x, z])
      const yaw = facing(zone, i)
      if (zone === 'Review' || zone === 'Planning') {
        const [cx, , cz] = center(zone)
        const target = Math.atan2(cx - x, cz - z)
        assert.ok(Math.cos(yaw - target) > 0.58, zone + ' faces table ' + slot)
        continue
      }
      const theta = orientation(zone, slot)
      const offset = slot % 2 ? 0.17 : 0.07
      const dx = 0.855 * Math.sin(theta) - offset * Math.cos(theta)
      const dz = 0.855 * Math.cos(theta) + offset * Math.sin(theta)
      assert.ok((dx * Math.sin(yaw) + dz * Math.cos(yaw)) / Math.hypot(dx, dz) > 0.999)
    }
  }
})

test('an overflow page retains the selected identity and safely handles removal', () => {
  const crew = Array.from({ length: 18 }, (_, i) => ({
    name: 'Named ' + i,
    id: 'build-' + i,
    kind: 'Agents' as const,
    role: 'Builder' as const,
    body: '',
  }))
  const people = floorPeople(crew, [], [], [])
  const focus = { kind: 'person' as const, id: 'build-16' }
  const view = resolveFocus(focus, people)
  assert.equal(view.pages, 3)
  assert.equal(view.page, 2)
  assert.equal(view.visible.length, 2)
  assert.equal(view.person?.agent.id, focus.id)
  const fewer = people.slice(0, 8)
  assert.equal(resolveFocus(focus, fewer).zone, undefined)
  assert.equal(resolveFocus({ kind: 'zone', zone: 'Building', page: 2 }, fewer).page, 0)
})

test('planned work does not imply a live coding turn, and only the actual browser tester shows as testing', () => {
  const agents = openLibrary()
  const crew = staffProject(agents, 'web app', [])
  const assignee = crew.builders[0].id
  const { issues } = applyBoard(
    emptyBoard(),
    { type: 'create', title: 'Add pickup', assignee },
    agents,
    1,
    'You',
  )
  const people = floorPeople(agents, [], [], issues)
  assert.deepEqual(
    people.filter((p) => p.status === 'assigned').map((p) => p.agent.id),
    [assignee],
  )
  const tester = crew.reviewers.find((p) => p.role === 'Tester')!
  const ticket = {
    phase: 'building',
    progress: 'Checking',
    crew,
    qaBrowser: { tester: tester.name, live: true },
  } as Ticket
  const updated = floorPeople(agents, [], [ticket], issues)
  assert.deepEqual(
    updated.filter((p) => p.status === 'live').map((p) => p.agent.id),
    [tester.id],
  )
  assert.deepEqual(updated.map(workstation), people.map(workstation))
})
