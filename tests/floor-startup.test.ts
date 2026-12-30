import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareScene } from '../src/floor/prepareScene.ts'
import { waitForFirstFrame } from '../src/floor/firstFrame.ts'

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

function softwareFrame() {
  const style = { visibility: 'inherit' }
  let published = 0,
    deleted = 0,
    result = 0x911b
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    TIMEOUT_EXPIRED: 0x911b,
    fenceSync: () => ({}) as WebGLSync,
    flush() {},
    deleteSync() {
      deleted++
    },
    clientWaitSync(_sync: WebGLSync, flags: number, timeout: number) {
      assert.equal(flags, 0)
      assert.equal(timeout, 0)
      return result
    },
  } as const
  return {
    style,
    gl,
    signal(value: number) {
      result = value
    },
    publish() {
      published++
    },
    counts() {
      return [published, deleted]
    },
  }
}

test('software drawing waits without blocking and publishes once after the signal', (t) => {
  const clock = frames()
  t.after(clock.restore)
  const f = softwareFrame()
  const cancel = waitForFirstFrame(f.gl, f.style, f.publish)
  clock.frame()
  assert.equal(f.style.visibility, 'hidden')
  assert.deepEqual(f.counts(), [0, 0])
  f.signal(0x911c)
  clock.frame()
  assert.equal(f.style.visibility, 'inherit')
  assert.deepEqual(f.counts(), [1, 1])
  f.style.visibility = 'visible'
  cancel?.()
  assert.equal(f.style.visibility, 'visible')
  assert.deepEqual(f.counts(), [1, 1])
})

test('switching skins discards the old frame even if its callback escapes cancellation', (t) => {
  const clock = frames()
  t.after(clock.restore)
  globalThis.cancelAnimationFrame = () => {}
  const f = softwareFrame()
  const cancel = waitForFirstFrame(f.gl, f.style, f.publish)
  cancel?.()
  cancel?.()
  assert.equal(f.style.visibility, 'inherit')
  f.signal(0x911c)
  clock.frame()
  assert.deepEqual(f.counts(), [0, 1])
})

test('missing, failed and overdue fences fall back to browser presentation', (t) => {
  const clock = frames()
  t.after(clock.restore)
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const mode of ['missing', 'failed', 'timeout']) {
    const f = softwareFrame()
    if (mode === 'failed') f.signal(0x911d)
    waitForFirstFrame(
      mode === 'missing' ? { ...f.gl, fenceSync: () => null } : f.gl,
      f.style,
      f.publish,
    )
    if (mode === 'timeout') now += 15001
    clock.frame()
    assert.equal(f.style.visibility, 'inherit')
    assert.deepEqual(f.counts(), [1, mode === 'missing' ? 0 : 1])
  }
})

test('software startup yields to navigation and cancels a pending resume on cover or exit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const clock = frames()
  t.after(clock.restore)
  let builds = 0
  function* world() {
    builds++
  }
  for (const exit of [true, false]) {
    const scene = prepareScene(
      world(),
      async () => {},
      () => {},
      (error) => assert.fail(String(error)),
    )
    scene.setPaused(true)
    scene.setPaused(false, 1500)
    t.mock.timers.tick(1000)
    scene.setPaused(true)
    scene.setPaused(false, 1500)
    if (exit) scene.cancel()
    t.mock.timers.tick(1499)
    clock.frame()
    assert.equal(builds, 0)
    t.mock.timers.tick(1)
    clock.frame()
    assert.equal(builds, exit ? 0 : 1)
    scene.cancel()
  }
})
