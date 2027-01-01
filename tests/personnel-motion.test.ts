import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { Vector3 } from 'three'
import { departments, facing, workstation } from '../src/floor/departments.ts'

// Node strips .ts but cannot load TSX or Vite's imported textures.
const entry = new URL('../src/floor/Personnel.tsx', import.meta.url)
const hook = registerHooks({
  load(url, context, next) {
    if (url !== entry.href) return next(url, context)
    const result = buildSync({
      entryPoints: [fileURLToPath(entry)],
      bundle: true,
      write: false,
      platform: 'node',
      format: 'esm',
      packages: 'external',
      loader: { '.glsl': 'text', '.glb': 'empty', '.hdr': 'empty' },
    })
    return { format: 'module', shortCircuit: true, source: result.outputFiles[0].text }
  },
})
const { deskMotion } = await import('../src/floor/Personnel.tsx').finally(() => hook.deregister())

test('live stage sequence moves the operator relative to each workstation without moving its anchor', () => {
  for (const zone of departments)
    for (let index = 0; index < 8; index++) {
      const at = new Vector3(...workstation({ zone, index }))
      const step = deskMotion(at, facing(zone, index))
      const stops = new Set<string>()
      for (const phase of [
        'Planning',
        'Testing',
        'Building',
        'Testing',
        'Building',
        'Review',
      ] as const) {
        const start = step(phase, false, 0, true).clone()
        const mid = step(phase, false, 1 / 60, true).clone()
        for (let frame = 0; frame < 60; frame++) step(phase, false, 1 / 60, true)
        const end = step(phase, false, 0, true)
        assert.ok(mid.distanceTo(start) > 0 && mid.distanceTo(end) < start.distanceTo(end))
        assert.ok(end.distanceTo(at) <= 0.2)
        stops.add(end.toArray().join(':'))
      }
      assert.equal(stops.size, 4)
      assert.deepEqual(at.toArray(), workstation({ zone, index }))
    }
})

test('rapid retargeting cancels stale travel, excursions own the pose and disabled motion snaps', () => {
  const origin = new Vector3()
  const step = deskMotion(origin, 0)
  step('Building', false, 0.08, true)
  const testing = step('Testing', false, 0.04, true).clone()
  assert.ok(testing.x > 0)
  const review = step('Review', false, 0.03, true)
  assert.ok(review.x < testing.x && review.z < testing.z)
  assert.deepEqual(step('Review', true, 0.01, true), origin)
  assert.deepEqual(step('Testing', true, 0.05, true), origin)
  assert.deepEqual(step('Building', false, 0, false).toArray(), [0, 0, 0.105])
  for (const phase of ['Queued', 'Done', undefined] as const) {
    step('Testing', false, 0, false)
    assert.deepEqual(step(phase, false, 0, false), origin)
  }
})
