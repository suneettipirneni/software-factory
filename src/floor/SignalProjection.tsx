import { points, markerPosition } from './markers'
import { bubblePosition, type Obstacle } from './bubblePosition'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, type RefObject } from 'react'
import { Vector3 } from 'three'

// Move the annotation with the mesh. No React layout updates during orbit.
export function SignalProjection({ plane }: { plane: RefObject<HTMLDivElement | null> }) {
  const pos = useMemo(() => new Vector3(), [])
  const invalidate = useThree((s) => s.invalidate)
  const parent = useThree((s) => s.gl.domElement.closest('.floor'))
  useEffect(() => {
    if (!parent) return
    const observer = new MutationObserver(() => invalidate())
    observer.observe(parent, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-task'],
      childList: true,
    })
    return () => observer.disconnect()
  }, [parent, invalidate])
  useFrame(({ scene, size, camera }) => {
    const root = plane.current
    if (!root) return
    const lines = root.firstElementChild!
    const bubble = root.lastElementChild as HTMLElement
    const project = (id?: string) => {
      if (!id) return
      const mesh = scene.children.find(
        (c) => c.name === 'bot-' + id || c.userData.sessions?.includes(id),
      )
      if (!mesh) return
      pos.copy(mesh.position)
      pos.y += 1.55
      pos.project(camera)
      return {
        x: Math.round(((pos.x + 1) * size.width) / 2),
        y: Math.round(((1 - pos.y) * size.height) / 2),
      }
    }
    const target = project(root.dataset.task)
    root.hidden =
      !target || target.x < 0 || target.x > size.width || target.y < 0 || target.y > size.height
    if (!target || root.hidden) return
    const { x, y } = target
    const from = project(root.dataset.from)
    const narrow = size.width < 580
    const w = narrow ? 156 : 198
    const close = parent?.hasAttribute('data-phase')
    const h = (narrow ? 48 : 71) + (bubble.childElementCount > 1 ? 27 : 0)
    const avoid: Obstacle[] = []
    if (!close) {
      pos.set(-5.24, 2.2, 1.42).project(camera)
      avoid.push({
        x: ((pos.x + 1) * size.width) / 2 - 61,
        y: ((1 - pos.y) * size.height) / 2 - 38,
        w: 122,
        h: 136,
      })
      for (const point of points) {
        pos
          .set(...markerPosition(point, parent?.getAttribute('data-skin') === 'Factory' ? 'Factory' : 'Office'))
          .project(camera)
        const half = narrow ? 41 : 61
        avoid.push({
          x: ((pos.x + 1) * size.width) / 2 - half,
          y: ((1 - pos.y) * size.height) / 2 - 19,
          w: half * 2,
          h: 38,
        })
      }
      for (const bot of scene.children) {
        if (!bot.name.startsWith('bot-')) continue
        const p = project(bot.name.slice(4))
        if (p) avoid.push({ x: p.x - 26, y: p.y - 6, w: 52, h: 60 })
      }
    }
    const { left, bottom } = close
      ? { left: Math.max(6, x - w - 18), bottom: Math.max(72 + h, y - 24) }
      : bubblePosition(size.width, size.height, x, y, w, h, avoid)
    const transform = 'translate3d(' + left + 'px,' + bottom + 'px,0) translateY(-100%)'
    if (bubble.style.transform !== transform) bubble.style.transform = transform
    const path = from
      ? 'M' +
        from.x +
        ' ' +
        from.y +
        ' Q' +
        Math.round((from.x + x) / 2) +
        ' ' +
        (Math.min(from.y, y) - 75) +
        ' ' +
        x +
        ' ' +
        y
      : ''
    const anchor = Math.min(left + w - 15, Math.max(left + 15, x))
    const leader = 'M' + anchor + ' ' + (bottom > y ? bottom - h : bottom) + ' L' + x + ' ' + y
    function set(i: number, attr: string, val: string) {
      const el = lines.children[i]
      if (el.getAttribute(attr) !== val) el.setAttribute(attr, val)
    }
    set(0, 'd', path)
    set(1, 'd', path)
    set(2, 'd', leader)
    set(3, 'cx', String(x))
    set(3, 'cy', String(y))
  })
  return null
}
