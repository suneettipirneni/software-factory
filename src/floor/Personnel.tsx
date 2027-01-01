import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { type Group, Vector3 } from 'three'
import { officeLife, excursionPose } from './officeLife'
import { recreation } from './recreation'
import { travelPose } from './travelPose'
import { officeWorker, deskPose } from './deskPose'
import { headwear } from './accessories'
import { release } from './studio'
import { workstation, facing, departments, departmentColors, type FloorPerson } from './departments'
import type { Task } from '../tasks/types'

type Props = {
  people: FloorPerson[]
  focus?: (id: string) => void
  selected?: string
  task?: Task
  moving: boolean
}

// Four shared models keep heavy geometries and textures independent of headcount.
// Clone the rig only, so each teammate can still blink and turn independently.
export function Personnel(props: Props) {
  const models = useMemo(
    () =>
      departments.map((zone) => officeWorker(parseInt(departmentColors[zone].slice(1), 16), zone)),
    [],
  )
  useEffect(() => () => models.forEach(release), [models])
  const office = useMemo(officeLife, [])
  const table = useMemo(recreation, [])
  useEffect(() => () => release(table.group), [table])
  useFrame((_, dt) => {
    table.update(office.step(props.people, props.moving ? Math.min(0.14, dt) : 0, props.selected))
  }, -1.4)
  return (
    <>
      <primitive object={table.group} />
      {props.people.map((person) => (
        <Teammate
          key={person.agent.id}
          office={office}
          person={person}
          model={models[departments.indexOf(person.zone)]}
          {...props}
        />
      ))}
    </>
  )
}

// An operator rolls in to type, shifts toward the test panel and pulls
// back to present a review. Coordinates are relative to their own desk.
const offsets = {
  idle: [0, 0],
  Planning: [-0.09, -0.09],
  Building: [0, 0.105],
  Testing: [0.15, -0.055],
  Review: [0, -0.19],
} as const

export function deskMotion(home: Vector3, yaw: number) {
  type Phase = keyof typeof offsets | 'away'
  let phase: Phase = 'idle'
  const position = home.clone()
  const target = home.clone()
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  return (stage: Task['stage'] | undefined, away: boolean, dt: number, moving: boolean) => {
    // Read the current assignment each frame. A new stage supersedes
    // unfinished travel, and an excursion always owns the actor until return.
    const next: Phase = away
      ? 'away'
      : !stage || stage === 'Done' || stage === 'Queued'
        ? 'idle'
        : stage
    if (phase !== next) {
      phase = next
      const [side, forward] = offsets[phase === 'away' ? 'idle' : phase]
      target.set(home.x + cos * side + sin * forward, home.y, home.z - sin * side + cos * forward)
    }
    if (!moving || away || position.distanceToSquared(target) < 0.000001) position.copy(target)
    else position.lerp(target, 1 - Math.exp(-7 * Math.min(dt, 0.1)))
    return position
  }
}

function Teammate({
  office,
  person,
  model,
  focus,
  moving,
  selected,
  task,
}: Props & { person: FloorPerson; model: Group; office: ReturnType<typeof officeLife> }) {
  const { agent, zone, index, status } = person
  const canvas = useThree((s) => s.gl.domElement)
  useEffect(
    () => () => {
      canvas.style.cursor = ''
    },
    [canvas],
  )
  const actor = useRef<Group>(null!)
  // Keep the live activity attached while React updates task metadata.
  // The camera reads it in the same commit as the selection change.
  useLayoutEffect(() => {
    actor.current.userData.sessions = person.tasks.map((t) => String(t.id))
  }, [person.tasks])
  const { bot, hat, seat, travel } = useMemo(() => {
    const bot = model.clone()
    const seed = Array.from(agent.id).reduce((n, c) => (31 * n + c.charCodeAt(0)) >>> 0, 0)
    const hat = headwear(seed)
    bot.getObjectByName('head')!.add(hat)
    const seat = bot.getObjectByName('seat') as Group
    seat.removeFromParent()
    return { bot, hat, seat, travel: travelPose(bot, zone) }
  }, [model, agent.id, zone])
  useEffect(
    () => () => {
      release(hat)
      release(travel.gear)
    },
    [hat, travel],
  )
  const at = useMemo(() => new Vector3(...workstation({ zone, index })), [zone, index])
  const roll = useMemo(() => deskMotion(at, facing(zone, index)), [at, zone, index])
  const assignment = task && person.tasks.find((t) => t.id === task.id && t.repo === task.repo)
  const session = assignment?.id
  useLayoutEffect(() => {
    if (session === undefined) return
    return () => {
      delete canvas.dataset.worker
    }
  }, [canvas, session])
  const chosen = selected === agent.id || !!assignment
  const seed = index + departments.indexOf(zone) * 11
  const animate = useMemo(
    () => deskPose(bot, seat, seed, facing(zone, index), zone),
    [bot, seat, seed, zone, index],
  )
  const time = useRef(0)
  const active = status === 'live'
  useFrame(({ gl, camera }, dt) => {
    if (moving) time.current += Math.min(0.1, dt)
    const t = time.current
    const trip = office.actors.get(agent.id)
    const location = actor.current.position
    const pose = trip && excursionPose(trip)
    const desk = roll(assignment?.stage, !!pose, dt, moving)
    seat.position.copy(desk)
    if (pose) {
      const { x, z } = pose
      location.set(x, 0, z)
    } else location.copy(desk)
    const away = trip && trip.distance > 0
    actor.current.userData.activity = away
      ? trip.phase === 'visiting'
        ? trip.activity
        : trip.phase
      : 'desk'
    const presenting = selected === agent.id || assignment?.stage === 'Review'
    animate(camera.position, location, presenting && !away, moving, Math.min(0.1, dt), t, active)
    travel.update(trip, pose, moving ? Math.min(dt, 0.14) : 0, t)
    if (assignment) {
      const tag = [assignment.stage, location.x, location.z].join(':')
      if (gl.domElement.dataset.worker !== tag) gl.domElement.dataset.worker = tag
    }
  }, -1.2)
  return (
    <>
      <primitive object={seat} />
      <group
        ref={actor}
        name={'person-' + agent.id}
        onClick={(e) => {
          e.stopPropagation()
          if (e.delta < 5) focus?.(agent.id)
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          canvas.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          canvas.style.cursor = ''
        }}
      >
        <primitive object={bot} />
        {(chosen || status !== 'available') && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position-y={0.034}>
            <ringGeometry args={[0.45, chosen ? 0.52 : 0.48, 40]} />
            <meshBasicMaterial
              color={
                chosen
                  ? '#ffffff'
                  : active
                    ? '#6affc6'
                    : status === 'review'
                      ? '#ffbb52'
                      : departmentColors[zone]
              }
            />
          </mesh>
        )}
      </group>
    </>
  )
}
