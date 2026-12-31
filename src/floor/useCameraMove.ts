import { useRef, useLayoutEffect, type ComponentRef } from 'react'
import type { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { MathUtils, Spherical, Vector3 } from 'three'
import type { CameraAction } from './Floor'
import { nook, pong } from './officeRoutes'
import { center } from './departments'
import { position } from './portrait'
export const distance = 31
export function useCameraMove(
  action: CameraAction,
  moving: boolean,
  onZoom: (value: number) => void,
  loft: boolean,
) {
  const control = useRef<ComponentRef<typeof OrbitControls>>(null)
  const { camera, scene, invalidate, size: viewport } = useThree()
  const following = useRef<{ id: string; position: Vector3 } | null>(null)
  const tween = useRef<((fraction: number) => void) | null>(null)
  const start = useRef(0)
  const initial = useRef(true)
  const cancel = () => {
    tween.current = null
    following.current = null
  }
  useLayoutEffect(() => {
    const c = control.current!
    const origin = c.target.clone()
    const view = new Spherical().setFromVector3(camera.position.clone().sub(origin))
    const home = action.kind === 'reset'
    const close = action.kind === 'phase'
    const zooming = action.kind === 'department'
    const target = zooming
      ? new Vector3(...(action.at ?? center(action.zone)))
      : close
        ? action.at
          ? new Vector3(...action.at)
          : position(action.zone, action.index)
        : home
          ? loft
            ? new Vector3(-0.38, 0.28, 0.89)
            : new Vector3(0, 0.22, 0)
          : origin
    let activity: string | undefined
    following.current = null
    if ((zooming || close) && action.person) {
      const actor = scene.children.find((c) => c.name === 'person-' + action.person)
      if (actor) {
        target.copy(actor.position)
        activity = actor.userData.activity
      }
      following.current = { id: action.person, position: target.clone() }
    }
    const end = view.clone()
    if (zooming) {
      const portrait = !!action.at
      target.y = portrait ? (viewport.width <= 750 ? 0.25 : 0.86) : 0.55
      end.set(portrait ? 6.35 : 14.25, portrait ? 0.885 : 0.825, portrait ? 0.33 : 0.045)
      // Include the partner across the table. Keep the relative offset
      // when the selected person leaves so the camera never jumps.
      if (activity === 'rally' || activity === 'meeting') {
        const table = activity === 'rally' ? pong : nook
        target.x = table.x
        target.z = table.z
        end.set(activity === 'rally' ? 11.4 : 8.25, 0.98, activity === 'rally' ? 1.06 : 0.18)
      } else if (activity === 'coffee') end.set(7.2, 1.03, -0.28)
      if (portrait && viewport.width > 750) {
        const offset = end.radius * 0.125
        target.x += offset * Math.cos(end.theta)
        target.z -= offset * Math.sin(end.theta)
      }
    } else if (close) {
      target.y += action.zone === 'Queued' ? 0.765 : 0.77
      const angle = {
        Queued: -0.17,
        Planning: 0.05,
        Building: 0.11,
        Testing: 0.24,
        // Keep the pick arm clear of the leftmost reviewer’s silhouette.
        Review: action.index === 0 ? 0.37 : -0.18,
        Friction: 0.34,
      }[action.zone]
      const tilt = {
        Queued: 0.4,
        Planning: 0.24,
        Building: 0.23,
        Testing: 0.27,
        Review: 0.21,
        Friction: 0.24,
      }[action.zone]
      end.set(action.zone === 'Queued' ? 11 : 7.45, action.at ? 0.89 : Math.PI / 2 - tilt, angle)
    } else if (home) {
      end.setFromVector3(new Vector3(loft ? 7.35 : 8.4, 18, 22.5).setLength(distance))
    } else {
      end.radius =
        distance /
        MathUtils.clamp(distance / view.radius + (action.kind === 'in' ? 0.15 : -0.15), 0.6, 5.5)
    }
    const delta = end.theta - view.theta
    const sweep = Math.atan2(Math.sin(delta), Math.cos(delta))
    const render = (fraction: number) => {
      const t = fraction * fraction * (3 - 2 * fraction)
      c.target.lerpVectors(origin, target, t)
      camera.position
        .setFromSphericalCoords(
          MathUtils.lerp(view.radius, end.radius, t),
          MathUtils.lerp(view.phi, end.phi, t),
          view.theta + sweep * t,
        )
        .add(c.target)
      c.update()
      camera.updateMatrixWorld()
      if (fraction === 1) tween.current = null
      invalidate()
    }
    if (!initial.current && moving && (home || close || zooming)) {
      start.current = performance.now()
      tween.current = render
      invalidate()
    } else render(1)
    initial.current = false
  }, [action, camera, invalidate, loft])
  useFrame(() => {
    if (tween.current)
      tween.current(moving ? Math.min(1, (performance.now() - start.current) / 570) : 1)
    const follow = following.current
    const c = control.current
    if (!c || !follow) return
    const actor = scene.children.find((child) => child.name === 'person-' + follow.id)
    if (!actor || actor.position.equals(follow.position)) return
    const dx = actor.position.x - follow.position.x
    const dz = actor.position.z - follow.position.z
    camera.position.x += dx
    camera.position.z += dz
    c.target.x += dx
    c.target.z += dz
    c.update()
    camera.updateMatrixWorld()
    if (!tween.current) follow.position.copy(actor.position)
  }, -0.5)
  const changed = () => {
    const c = control.current
    if (!c) return
    // Keep the floor in reach while looking around the surrounding office.
    // Translate eye and target together so the pan never changes zoom.
    const dx = MathUtils.clamp(c.target.x, -9.5, 9.5) - c.target.x
    const dz = MathUtils.clamp(c.target.z, -5, 6.5) - c.target.z
    c.target.x += dx
    c.target.z += dz
    camera.position.x += dx
    camera.position.z += dz
    onZoom(Math.round((100 * distance) / c.getDistance()))
  }
  return { control, cancel, changed }
}
