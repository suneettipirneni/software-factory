import type { FloorPerson } from './departments.ts'
import { along, officeRoute, type Activity } from './officeRoutes.ts'

type Phase = 'outbound' | 'waiting' | 'visiting' | 'returning'
export type Excursion = {
  id: string
  zone: FloorPerson['zone']
  index: number
  activity: Activity
  slot: number
  route: ReturnType<typeof officeRoute>
  phase: Phase
  depart: number
  distance: number
  seconds: number
}
type Visit = { people: Excursion[]; shared?: string; elapsed: number }
const duration = { coffee: 10, rally: 15.84, meeting: 13 }
const rest = { coffee: 5, rally: 9, meeting: 22 }

// Pair directly linked live sessions and managers on the same running delivery.
// The independent builds and blind reviews stay separate, even visually.
// A visit is a visualization of the assignment, never a new transcript event.
export function collaboration(person: FloorPerson) {
  if (person.status === 'review') return
  const active = person.tasks.find(
    (t) => t.following && !t.paused && (t.stage === 'Planning' || t.stage === 'Building'),
  )
  if (active) return 'session/' + active.repo + '/' + (active.parent ?? active.id)
  if (person.status !== 'assigned' || person.tasks.length) return
  const ticket = person.tickets.find(
    (t) =>
      (t.phase === 'building' || t.phase === 'researching') &&
      [t.crew?.delivery, t.crew?.lead, t.crew?.quality].some(
        (member) => member?.id === person.agent.id,
      ),
  )
  if (ticket) return ticket.id + '/' + ticket.phase
}

function eligible(person: FloorPerson, visit: Visit) {
  return visit.shared ? collaboration(person) === visit.shared : person.status === 'available'
}

const outward = 1.98
const homeward = 2.15

// Reserve the narrow shared aisles before leaving a seat. Check only the
// moving pairs at dispatch, rather than testing paths on every frame.
function clearDeparture(trip: Excursion, others: Map<string, Excursion>, now: number) {
  const traffic = [...others.values()].filter(
    (other) => other !== trip && (other.phase === 'outbound' || other.phase === 'returning'),
  )
  const projected = (walker: Excursion, t: number) => {
    const back = walker.phase === 'returning'
    const d =
      walker.distance + Math.max(0, t - Math.max(now, walker.depart)) * (back ? -homeward : outward)
    if (d <= 0 || d >= walker.route.length) return
    return along(walker.route, d, back)
  }
  if (!traffic.length) return
  for (let attempt = 0; attempt < 32; attempt++) {
    let conflict = false
    for (let t = trip.depart + 0.08; t < trip.depart + 15; t += 0.11) {
      const at = projected(trip, t)
      if (!at) break
      conflict = traffic.some((other) => {
        const pos = projected(other, t)
        return pos && Math.hypot(pos.x - at.x, pos.z - at.z) < 0.87
      })
      if (conflict) break
    }
    if (!conflict) break
    trip.depart += 0.48
  }
}

// Scene-local clock and reservations. Pausing or covering the canvas also
// stops the clock, so background time can never fast-forward a walk.
export function officeLife() {
  const visits = new Map<Activity, Visit>()
  const actors = new Map<string, Excursion>()
  const last = new Map<string, number>()
  const next = { coffee: 0.75, rally: 2.1, meeting: 0.45 }
  let now = 0
  let scan = 0

  function sendHome(visit: Visit) {
    for (const trip of visit.people) {
      if (trip.phase === 'returning') continue
      trip.phase = 'returning'
      trip.depart = now
      if (trip.distance === trip.route.length) clearDeparture(trip, actors, now)
    }
  }

  function invite(people: FloorPerson[], activity: Activity, selected?: string) {
    if (visits.has(activity) || now < next[activity]) return
    const free = people.filter((p) => !actors.has(p.agent.id) && selected !== p.agent.id)
    const group: Excursion[] = []
    let shared: string | undefined
    if (activity === 'meeting') {
      shared = free
        .map(collaboration)
        .find((id) => id && free.filter((p) => collaboration(p) === id).length > 1)
      if (!shared) return
    } else if (
      activity === 'coffee' &&
      free.filter((p) => p.status === 'available').length === 2 &&
      next.rally < next.coffee + 2
    )
      return
    const visit: Visit = { people: group, shared, elapsed: 0 }
    const eligiblePeople = free.filter((p) => eligible(p, visit))
    const count = activity === 'coffee' ? 1 : 2
    if (eligiblePeople.length < count) return
    for (let slot = 0; slot < count; slot++) {
      // Rotate breaks across the whole roster. For equally rested people
      // prefer a nearby seat so the first activity is visible immediately.
      const candidates = eligiblePeople.map((p) => ({ p, route: officeRoute(p, activity, slot) }))
      const score = (c: (typeof candidates)[number]) =>
        (last.get(c.p.agent.id) ?? -1000) + c.route.length * 0.34
      const { p, route } = candidates.sort((a, b) => score(a) - score(b))[0]
      eligiblePeople.splice(eligiblePeople.indexOf(p), 1)
      const trip: Excursion = {
        id: p.agent.id,
        zone: p.zone,
        index: p.index,
        slot,
        route,
        activity,
        phase: 'outbound',
        distance: 0,
        seconds: 0,
        depart: now + slot * 0.8,
      }
      clearDeparture(trip, actors, now)
      actors.set(trip.id, trip)
      group.push(trip)
    }
    visits.set(activity, visit)
  }

  function step(people: FloorPerson[], dt: number, selected?: string) {
    now += dt
    for (const [activity, visit] of visits) {
      for (const trip of visit.people) {
        if (actors.get(trip.id) !== trip) continue
        const p = people.find((p) => p.agent.id === trip.id)
        if (!p || trip.index !== p.index || trip.zone !== p.zone) {
          actors.delete(trip.id)
          sendHome(visit)
        } else if (!eligible(p, visit)) sendHome(visit)
      }
      if (visit.people[0].phase === 'visiting') {
        visit.elapsed += dt
        if (visit.elapsed >= duration[activity]) sendHome(visit)
      }
      for (const trip of visit.people) {
        if (actors.get(trip.id) !== trip) continue
        trip.seconds = visit.elapsed
        if (trip.phase === 'outbound' && now >= trip.depart) {
          trip.distance = Math.min(trip.route.length, trip.distance + dt * outward)
          if (trip.distance === trip.route.length) trip.phase = 'waiting'
        } else if (trip.phase === 'returning' && now >= trip.depart) {
          trip.distance = Math.max(0, trip.distance - dt * homeward)
          if (trip.distance === 0) {
            actors.delete(trip.id)
            last.set(trip.id, now)
          }
        }
      }
      if (visit.people.every((p) => p.phase === 'waiting')) {
        // Both players must be present and facing the table before the serve.
        visit.elapsed += dt
        if (visit.elapsed >= 0.33) {
          visit.elapsed = 0
          for (const p of visit.people) {
            p.phase = 'visiting'
            p.seconds = 0
          }
        }
      }
      if (visit.people.every((p) => actors.get(p.id) !== p)) {
        visits.delete(activity)
        next[activity] = now + rest[activity]
      }
    }
    if (now >= scan && dt > 0) {
      scan = now + 0.32
      invite(people, 'meeting', selected)
      invite(people, 'rally', selected)
      invite(people, 'coffee', selected)
    }
    const rally = visits.get('rally')
    return rally?.people[0].phase === 'visiting' ? rally.elapsed : undefined
  }
  return { actors, step }
}

export function excursionPose(trip: Excursion) {
  const { phase, route, distance } = trip
  const returning = phase === 'returning'
  const at = along(route, distance, returning)
  const walking = (phase === 'outbound' || returning) && distance < route.length
  if (!walking) at.yaw = route.yaw
  // Short bots hop out over the seat back and step up onto the window stools.
  const lift = Math.min(1, distance / 0.93)
  const stool = trip.activity === 'meeting' ? Math.max(0, 1 - (route.length - distance) / 0.78) : 0
  const arc = Math.sin(Math.PI * lift)
  const height =
    0.277 * (1 - lift) +
    arc * (trip.zone === 'Review' ? 0.72 : 0.59) +
    0.49 * stool +
    0.19 * Math.sin(Math.PI * stool)
  return { ...at, walking, lift, stool, height }
}
