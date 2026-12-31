import { loadStudio, release } from './studio'
import { waitForFirstFrame } from './firstFrame'
import { Personnel } from './Personnel'
import { staffed } from './staffing'
import { taskRole } from '../tasks/identity'
import { useCameraMove, distance } from './useCameraMove'
import { pose, position } from './portrait'
import { SignalProjection } from './SignalProjection'
import { Canvas, useThree, useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { prepareScene } from './prepareScene'
import { useState, useRef, useMemo, useLayoutEffect, useEffect } from 'react'
import * as T from 'three'
import { grid, setupLighting } from './environment'
import { worker } from './crew'
import type { Skin } from './palette'
import { campus } from './campus'
import { colors, type Task } from '../tasks/types'
import type { FloorProps, CameraAction } from './Floor'
import { points, markerPosition } from './markers'

function SetPieces({
  skin,
  moving,
  covered,
  vacant,
  software,
  ready,
  children,
}: {
  ready: () => void
  children: React.ReactNode
  software: boolean
  skin: Skin
  moving: boolean
  covered: boolean
  vacant: boolean
}) {
  const { scene, gl, camera, invalidate } = useThree()
  const drawing = useRef(false)
  // Keep Fiber's animation clock running, but never queue more software
  // frames behind a pending first draw.
  useFrame(
    () => {
      if (software && !drawing.current) gl.render(scene, camera)
    },
    software ? 1 : 0,
  )
  const elapsed = useRef(0)
  const [set, setModel] = useState<{ model: T.Scene; animate: (time: number) => void }>()
  const [failure, setFailure] = useState<Error>()
  const preparation = useRef<ReturnType<typeof prepareScene> | null>(null)
  const hidden = useRef(covered)
  useLayoutEffect(() => {
    // A software renderer can monopolize the compositor on its first draw.
    // Let the newly uncovered transcript handle immediate navigation first.
    hidden.current = covered
    preparation.current?.setPaused(covered, software ? 1500 : 0)
  }, [covered, software])
  useEffect(() => {
    let disposed = false
    const model = new T.Scene()
    grid(model, skin === 'Factory')
    setupLighting(model, software, skin === 'Factory')
    const assets = skin === 'Factory' ? loadStudio() : undefined
    let pending: ReturnType<typeof prepareScene> | undefined
    function begin(parts: Generator<void, (time: number) => void>) {
      if (disposed) return
      pending = prepareScene(
        parts,
        async () => {
          await assets?.attach(model)
          if (!disposed) await gl.compileAsync(model, camera)
        },
        (animate) => {
          animate(0)
          setModel({ model, animate })
        },
        (error) => setFailure(error instanceof Error ? error : Error(String(error))),
      )
      preparation.current = pending
      // Give first-paint navigation (including the inbox menu) a chance to
      // finish before submitting the expensive software shader work.
      if (software) pending.setPaused(true)
      pending.setPaused(hidden.current, software ? 500 : 0)
    }
    if (skin === 'Factory') begin(campus(model))
    else
      void import('./world')
        .then(({ world }) => begin(world(model, skin)))
        .catch((error) => {
          if (!disposed) setFailure(error)
        })

    return () => {
      preparation.current = null
      disposed = true
      pending?.cancel()
      assets?.dispose()
      release(model)
      model.environment?.dispose()
    }
  }, [skin, software, gl, camera])
  useLayoutEffect(() => {
    if (!set) return
    scene.environment = set.model.environment
    scene.environmentIntensity = set.model.environmentIntensity
    gl.shadowMap.needsUpdate = true
    const previous = scene.onAfterRender
    let cancel: (() => void) | undefined
    scene.onAfterRender = function (...args) {
      scene.onAfterRender = previous
      previous.apply(this, args)
      const context = gl.getContext()
      if (!software || !('fenceSync' in context)) return ready()
      drawing.current = true
      cancel = waitForFirstFrame(context, gl.domElement.style, () => {
        drawing.current = false
        invalidate()
        ready()
      })
    }
    invalidate()
    return () => {
      scene.onAfterRender = previous
      cancel?.()
      drawing.current = false
      scene.environment = null
    }
  }, [set, scene, gl, ready, invalidate, software])
  useLayoutEffect(() => {
    const alreadyStaffed = set?.model.getObjectByName('standby-lead')
    if (alreadyStaffed) alreadyStaffed.visible = vacant
  }, [set, vacant])
  const back = useMemo(() => set?.model.getObjectByName('window-wall'), [set])
  useFrame((_, dt) => {
    // Cut the window wall away as the camera moves behind it, including
    // while motion is paused. The seated team remains selectable.
    if (back) back.visible = camera.position.z > -4.52
    if (moving && set) {
      elapsed.current += Math.min(dt, 0.09)
      set.animate(elapsed.current)
    }
  })
  if (failure) throw failure
  return set ? (
    <>
      <primitive object={set.model} />
      {children}
    </>
  ) : null
}
function Agent({
  task,
  index,
  skin,
  moving,
  focus,
  portrait,
  onClick,
}: {
  task: Task
  index: number
  skin: Skin
  moving: boolean
  focus: boolean
  portrait: boolean
  onClick: () => void
}) {
  const role = taskRole(task)
  const color =
    role === 'Reviewer'
      ? 0xffaa25
      : role === 'Tester'
        ? 0x21b69b
        : role === 'Lead'
          ? 0x409bfb
          : 0x9564f0
  const bot = useMemo(() => worker(new T.Group(), color, skin), [skin, color])
  useEffect(() => () => release(bot), [bot])
  const body = useRef<T.Group>(null!)
  const target = useMemo(
    () => position(task.stage === 'Done' ? 'Review' : task.stage, index),
    [task.stage, index],
  )
  const animate = useMemo(() => pose(bot, task.id), [bot, task.id])
  const initial = useRef(target)
  const time = useRef(0)
  useFrame(({ gl, camera }, dt) => {
    const b = body.current
    if (moving) time.current += dt
    const walking = b.position.distanceTo(target) > 0.045
    b.position.lerp(target, moving ? 1 - Math.exp(-Math.min(dt, 0.09) * 4) : 1)
    bot.position.y =
      moving && !task.paused
        ? Math.abs(Math.sin(time.current * (walking ? 15 : 3))) * (walking ? 0.117 : 0.035)
        : 0
    const yaw = walking
      ? Math.atan2(target.x - b.position.x, target.z - b.position.z)
      : 0.21 + Math.sin(time.current * 1.92 + index) * 0.23
    animate(
      camera.position,
      b.position,
      portrait,
      moving,
      Math.min(dt, 0.1),
      yaw,
      time.current,
      Boolean(task.paused),
    )
    bot.scale.setScalar(task.stage === 'Planning' ? 1 : 1.075)
    if (focus) {
      const location = [task.stage, b.position.x.toFixed(2), b.position.z.toFixed(2)].join(':')
      if (gl.domElement.dataset.worker !== location) gl.domElement.dataset.worker = location
    }
  })
  return (
    <group
      name={'bot-' + task.id}
      ref={body}
      position={initial.current}
      onClick={(e) => {
        e.stopPropagation()
        if (e.delta < 5) onClick()
      }}
    >
      <primitive object={bot} />
      {focus && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position-y={0.028}>
          <ringGeometry args={[0.456, 0.498, 48]} />
          <meshBasicMaterial color={colors[task.stage]} />
        </mesh>
      )}
    </group>
  )
}
function Viewport({
  props,
  action,
  onZoom,
  ready,
}: {
  props: FloorProps
  action: CameraAction
  onZoom: (value: number) => void
  ready: () => void
}) {
  const { size, camera, invalidate, gl, setDpr } = useThree()
  const software = useMemo(() => {
    const context = gl.getContext()
    const info = context.getExtension('WEBGL_debug_renderer_info')
    return (
      !!info &&
      /swiftshader|llvmpipe|software/i.test(context.getParameter(info.UNMASKED_RENDERER_WEBGL))
    )
  }, [gl])
  useLayoutEffect(() => {
    if (!software) return
    setDpr(props.motion ? 0.85 : 1)
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
  }, [software, gl, setDpr, props.skin, props.motion])

  const { control, cancel, changed } = useCameraMove(
    action,
    props.motion,
    onZoom,
    props.skin === 'Factory',
  )
  // A modest telephoto perspective maintains readable stations without
  // flattening the highlights across surfaces that point the same way.
  const aspect = Math.max(1, size.width) / Math.max(1, size.height)
  // The front corners project past the rear wall. Reserve the room they
  // need at home, keeping the selected floor plan inside the cutaway.
  const span =
    props.skin === 'Factory' ? Math.max(17.96, 25.97 / aspect) : Math.max(15.76, 18.85 / aspect)
  const fov = T.MathUtils.radToDeg(2 * Math.atan(span / (distance * 2)))
  useLayoutEffect(() => {
    if (camera instanceof T.PerspectiveCamera) {
      camera.aspect = aspect
      camera.fov = fov
    }
    camera.updateProjectionMatrix()
    invalidate()
  }, [aspect, fov, camera, invalidate])

  // Keep labels in the main React tree. Only move the overlay when the
  // camera or a teammate moves. Orbiting needs no React state updates.
  const projected = useMemo(() => new T.Vector3(), [])
  useFrame(({ scene }) => {
    const overlay = props.overlay?.current
    if (!overlay || !props.labels || !size.width || !size.height) return
    camera.updateMatrixWorld()
    Array.from(overlay.children).forEach((child, index) => {
      const el = child as HTMLElement
      const coords = el.dataset.position
      if (coords) {
        projected.fromArray(coords.split(',').map(Number))
        const actor = scene.children.find((c) => c.name === 'person-' + el.dataset.agent)
        if (actor) {
          projected.x = actor.position.x
          projected.z = actor.position.z
          const activity = actor.userData.activity
          if (el.dataset.activity !== activity) {
            el.dataset.activity = activity
            const place =
              activity === 'meeting'
                ? 'at the window table'
                : activity === 'rally'
                  ? 'playing ping pong'
                  : activity === 'coffee'
                    ? 'at the coffee bar'
                    : ''
            const name = el.textContent ?? ''
            el.setAttribute('aria-label', 'Inspect ' + name + (place ? ', ' + place : ''))
          }
          if (activity === 'meeting') projected.y += 0.19
        }
      } else if (points[index]) projected.set(...markerPosition(points[index], props.skin))
      else return
      projected.project(camera)
      const x = Math.round(((projected.x + 1) * size.width) / 2)
      const y = Math.round(((1 - projected.y) * size.height) / 2) - (coords ? 16 : 0)
      const transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%, -50%)'
      if (el.style.transform !== transform) el.style.transform = transform
    })
  })

  return (
    <>
      <OrbitControls
        ref={control}
        makeDefault
        enablePan={props.skin === 'Factory'}
        screenSpacePanning={false}
        enableDamping={false}
        rotateSpeed={0.57}
        minPolarAngle={0.32}
        maxPolarAngle={1.44}
        minDistance={distance / 5.5}
        maxDistance={distance / 0.6}
        onStart={cancel}
        onChange={changed}
      />
      {props.plane && <SignalProjection plane={props.plane} />}
      <SetPieces
        key={props.skin}
        ready={ready}
        software={software}
        skin={props.skin}
        moving={props.motion}
        covered={props.covered}
        vacant={!props.tasks.some((t) => t.stage === 'Planning')}
      >
        {props.skin === 'Factory' && props.people?.length ? (
          <Personnel
            people={props.people}
            selected={props.person}
            task={props.selected}
            moving={props.motion}
            focus={props.focus}
          />
        ) : (
          staffed(props.tasks, props.selected).map(({ task: t, index }) => (
            <Agent
              key={t.id}
              task={t}
              index={index}
              skin={props.skin}
              moving={props.motion}
              portrait={(props.portrait && t.id === props.selected?.id) || false}
              focus={t.id === props.selected?.id}
              onClick={() => props.show(t)}
            />
          ))
        )}
      </SetPieces>
    </>
  )
}
export default function Scene({
  props,
  action,
  onZoom,
  ready,
}: {
  props: FloorProps
  action: CameraAction
  onZoom: (value: number) => void
  ready: () => void
}) {
  return (
    <Canvas
      shadows="percentage"
      frameloop={props.motion && !props.covered ? 'always' : 'demand'}
      dpr={[1.25, 2]}
      camera={{ position: [8.4, 18, 22.5], fov: 30, near: 0.1, far: 130 }}
      gl={{ antialias: true, alpha: false }}
    >
      <Viewport props={props} action={action} onZoom={onZoom} ready={ready} />
    </Canvas>
  )
}
