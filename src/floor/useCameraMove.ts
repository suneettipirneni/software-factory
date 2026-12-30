import { useRef, useLayoutEffect, type ComponentRef } from 'react'
import type { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { MathUtils, Spherical, Vector3 } from 'three'
import type { CameraAction } from './Floor'
import { position } from './portrait'
export const distance = 31
export function useCameraMove(
  action: CameraAction,
  moving: boolean,
  onZoom: (value: number) => void,
) {
  const control = useRef<ComponentRef<typeof OrbitControls>>(null)
  const { camera, invalidate } = useThree()
  const tween = useRef<((fraction: number) => void) | null>(null)
  const start = useRef(0)
  const initial = useRef(true)
  const cancel = () => {
    tween.current = null
  }
  useLayoutEffect(() => {
    const c = control.current!
    const origin = c.target.clone()
    const view = new Spherical().setFromVector3(camera.position.clone().sub(origin))
    const home = action.kind === 'reset'
    const close = action.kind === 'phase'
    const target = close
      ? position(action.zone, action.index)
      : home
        ? new Vector3(0, 0.22, 0)
        : origin
    const end = view.clone()
    if (close) {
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
      end.set(action.zone === 'Queued' ? 11 : 7.45, Math.PI / 2 - tilt, angle)
    } else if (home) {
      end.setFromVector3(new Vector3(8.4, 18, 22.5).setLength(distance))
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
      if (fraction === 1) cancel()
      invalidate()
    }
    if (!initial.current && moving && (home || close)) {
      start.current = performance.now()
      tween.current = render
      invalidate()
    } else render(1)
    initial.current = false
  }, [action, camera, invalidate])
  useFrame(() => {
    if (tween.current)
      tween.current(moving ? Math.min(1, (performance.now() - start.current) / 820) : 1)
  }, -0.5)
  const changed = () => {
    if (control.current) onZoom(Math.round((100 * distance) / control.current.getDistance()))
  }
  return { control, cancel, changed }
}
