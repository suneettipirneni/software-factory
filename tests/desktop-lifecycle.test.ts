import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { desktopLifecycle, type Folder } from '../desktop/lifecycle.ts'
import { rendererHandshake } from '../desktop/navigation.ts'

const first = { path: 'one', key: '1' }
const second = { path: 'two', key: '2' }
function gate() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}
function setup() {
  const events: string[] = []
  const options = {
    choose: undefined as Folder | undefined,
    confirm: true,
    discard: false,
    failSave: false,
    failOpen: false,
    failShow: false,
    preparing: Promise.resolve(),
    saving: Promise.resolve(),
  }
  const app = desktopLifecycle({
    choose: async () => options.choose,
    confirm: () => options.confirm,
    discard: () => options.discard,
    report: () => events.push('error'),
    quit: () => events.push('quit'),
    async prepare(folder) {
      const record = (event: string) => events.push(event + ' ' + folder.path)
      record('prepare')
      await options.preparing
      if (options.failOpen) throw Error('unavailable')
      return {
        ...folder,
        show: () => {
          if (options.failShow) throw Error('changed')
          record('show')
        },
        hide: () => record('hide'),
        dispose: () => record('dispose'),
        async drain() {
          record('save')
          await options.saving
          if (options.failSave) throw Error('disk full')
        },
      }
    },
  })
  return { app, events, options }
}
test('cancel startup exits, cancel later and same checkout retain the backend', async () => {
  const empty = setup()
  await empty.app.open()
  assert.deepEqual(empty.events, ['quit'])
  const { app, events, options } = setup()
  await app.open(first)
  await app.open()
  options.confirm = false
  await app.open(second)
  await app.open(first)
  assert.deepEqual(events, ['prepare one', 'show one', 'show one'])
  assert.equal(app.phase(), 'active')
})
test('failed preparation, failed save and stale candidate each retain prior workspace and permit retry', async () => {
  for (const failure of ['failOpen', 'failSave', 'failShow'] as const) {
    const { app, events, options } = setup()
    await app.open(first)
    options[failure] = true
    await app.open(second)
    assert.equal(app.phase(), 'active')
    assert.ok(events.includes('error'))
    assert.ok(!events.includes('dispose one'))
    assert.equal(events.includes('dispose two'), failure !== 'failOpen')
    options[failure] = false
    await app.open(second)
    assert.deepEqual(events.slice(-4), ['prepare two', 'save one', 'show two', 'dispose one'])
  }
})
test('concurrent opens coalesce and quit preempts the staged switch', async () => {
  const { app, events, options } = setup()
  await app.open(first)
  const stage = gate()
  options.preparing = stage.wait
  const opening = app.open(second)
  assert.equal(opening, app.open(second))
  await Promise.resolve()
  assert.equal(app.phase(), 'opening')
  const quitting = app.stop('quit')
  stage.release()
  await quitting
  await app.open(first)
  assert.equal(app.phase(), 'stopped')
  assert.deepEqual(events, [
    'prepare one',
    'show one',
    'prepare two',
    'dispose two',
    'save one',
    'dispose one',
    'quit',
  ])
})
test('close retains the workspace, activation restores it, quit supersedes close during drain', async () => {
  const { app, events, options } = setup()
  await app.open(first)
  await app.stop('close')
  assert.equal(app.phase(), 'hidden')
  await app.activate()
  assert.deepEqual(events.slice(-3), ['save one', 'hide one', 'show one'])
  const stage = gate()
  options.saving = stage.wait
  const closing = app.stop('close')
  await Promise.resolve()
  assert.equal(app.phase(), 'closing')
  void app.stop('quit')
  assert.equal(app.phase(), 'quitting')
  stage.release()
  await closing
  assert.deepEqual(events.slice(-3), ['save one', 'dispose one', 'quit'])
})
test('save errors block close and quit until retry succeeds or user explicitly discards', async () => {
  for (const discard of [true, false]) {
    const { app, events, options } = setup()
    await app.open(first)
    options.failSave = true
    await app.stop('close')
    await app.stop('quit')
    assert.equal(app.phase(), 'active')
    assert.ok(!events.includes('dispose one'))
    options.discard = discard
    options.failSave = discard
    await app.stop('quit')
    assert.equal(app.phase(), 'stopped')
    assert.deepEqual(events.slice(-2), ['dispose one', 'quit'])
  }
})
test('handshake accepts only the app document and awaits the actual save callback', async () => {
  const origin = 'http://127.0.0.1:43123'
  let url = origin + '/api/state'
  let calls = 0
  const stage = gate()
  const page = {
    getURL: () => url,
    executeJavaScript: async (script: string) => {
      calls++
      return runInNewContext(script, { window: { __factoryFlushWrites: () => stage.wait } })
    },
  }
  await assert.rejects(rendererHandshake(page, origin, 'save'), /Unexpected/)
  assert.equal(calls, 0)
  url = origin + '/'
  await rendererHandshake(page, origin, 'ready')
  const save = rendererHandshake(page, origin, 'save')
  url += '#root=' + 'a'.repeat(24)
  stage.release()
  await assert.rejects(save, /changed/)
  await rendererHandshake(page, origin, 'save')
  await assert.rejects(
    rendererHandshake(
      { ...page, executeJavaScript: () => new Promise(() => {}) },
      origin,
      'save',
      5,
    ),
    /in time/,
  )
  await assert.rejects(
    rendererHandshake({ ...page, executeJavaScript: async () => false }, origin, 'ready'),
    /loading/,
  )
})

test('quit during a switch save drops the staged document and never promotes its stale completion', async () => {
  const { app, events, options } = setup()
  await app.open(first)
  const stage = gate()
  options.saving = stage.wait
  const switching = app.open(second)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(app.phase(), 'switching')
  assert.equal(app.stop('quit'), switching)
  stage.release()
  await switching
  assert.equal(app.phase(), 'stopped')
  assert.ok(!events.includes('show two'))
  assert.deepEqual(
    events.filter((e) => e.startsWith('dispose')),
    ['dispose two', 'dispose one'],
  )
  assert.equal(events.at(-1), 'quit')
})

test('install drains before swapping, refuses failed saves and cannot race a folder change', async () => {
  const { app, events, options } = setup()
  await app.open(first)
  options.failSave = true
  await assert.rejects(
    app.install(() => events.push('replace')),
    /disk full/,
  )
  assert.equal(app.phase(), 'active')
  options.failSave = false
  await assert.rejects(
    app.install(() => {
      throw Error('busy')
    }),
    /busy/,
  )
  assert.equal(app.phase(), 'active')
  const pause = gate()
  options.saving = pause.wait
  const update = app.install(() => events.push('replace'))
  await Promise.resolve()
  await assert.rejects(app.install(() => events.push('again')))
  const switchFolder = app.open(second)
  pause.release()
  await Promise.all([update, switchFolder])
  assert.deepEqual(events.slice(-4), ['save one', 'replace', 'dispose one', 'quit'])
  assert.equal(app.phase(), 'stopped')
})

test('closing while draining cancels the swap', async () => {
  const { app, events, options } = setup()
  await app.open(first)
  const pause = gate()
  options.saving = pause.wait
  const update = app.install(() => events.push('replace'))
  const closing = app.stop('close')
  pause.release()
  await assert.rejects(update, /canceled/)
  await closing
  assert.equal(events.includes('replace'), false)
  assert.equal(app.phase(), 'hidden')
})
