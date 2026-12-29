import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareScene } from '../src/floor/prepareScene.ts'

function frames() {
  const pending = new Map<number, FrameRequestCallback>()
  let next = 0
  const request = globalThis.requestAnimationFrame
  const cancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = (callback) => {
    pending.set(++next, callback)
    return next
  }
  globalThis.cancelAnimationFrame = (id) => {
    pending.delete(id)
  }
  return {
    frame() {
      for (const [id, callback] of [...pending]) {
        pending.delete(id)
        callback(performance.now())
      }
    },
    restore() {
      if (request) globalThis.requestAnimationFrame = request
      else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
      if (cancel) globalThis.cancelAnimationFrame = cancel
      else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
    },
  }
}

test('floor initialization yields, compiles on another frame and publishes only after completion', async (t) => {
  const clock = frames()
  t.after(clock.restore)
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const log: string[] = []
  function* parts() {
    log.push('build')
    now += 8
    yield
    log.push('batch')
    return 'floor'
  }
  prepareScene(
    parts(),
    async () => {
      log.push('compile')
    },
    (value) => log.push(value),
    (error) => assert.fail(String(error)),
  )
  clock.frame()
  assert.deepEqual(log, ['build'])
  clock.frame()
  assert.deepEqual(log, ['build', 'batch'])
  clock.frame()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(log, ['build', 'batch', 'compile', 'floor'])
})
test('unmounted floor ignores late compilation and a replacement can retry after a failure', async (t) => {
  const clock = frames()
  t.after(clock.restore)
  const log: string[] = []
  function* parts() {
    return 'new floor'
  }
  const start = (compile: () => Promise<void>) =>
    prepareScene(
      parts(),
      compile,
      (v) => log.push(v),
      () => log.push('failed'),
    )
  const stop = start(async () => {})
  stop.cancel()
  clock.frame()
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  const cancel = start(() => pending)
  clock.frame()
  clock.frame()
  await Promise.resolve()
  cancel.cancel()
  finish()
  start(async () => {
    throw Error('compiler unavailable')
  })
  clock.frame()
  clock.frame()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(log, ['failed'])
  start(async () => {})
  clock.frame()
  clock.frame()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(log, ['failed', 'new floor'])
})

test('covering the floor pauses new work and holds late shader completion until visible', async (t) => {
  const clock = frames()
  t.after(clock.restore)
  const calls: string[] = []
  function* world() {
    calls.push('build')
    return 'published'
  }
  let finish!: () => void
  const pending = prepareScene(
    world(),
    () =>
      new Promise<void>((resolve) => {
        calls.push('compile')
        finish = resolve
      }),
    (result) => calls.push(result),
    (err) => assert.fail(String(err)),
  )
  pending.setPaused(true)
  clock.frame()
  assert.deepEqual(calls, [])
  pending.setPaused(false)
  clock.frame()
  pending.setPaused(true)
  clock.frame()
  assert.deepEqual(calls, ['build'])
  pending.setPaused(false)
  clock.frame()
  pending.setPaused(true)
  finish()
  await Promise.resolve()
  clock.frame()
  assert.deepEqual(calls, ['build', 'compile'])
  pending.setPaused(false)
  pending.setPaused(false)
  clock.frame()
  assert.deepEqual(calls, ['build', 'compile', 'published'])
  pending.cancel()
})
