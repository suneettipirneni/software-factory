import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { desktopControl } from '../desktop/control.ts'
import { appGrants } from '../desktop/computer.ts'
import { attachApps, computerCalls } from '../server/codex/computer.ts'
import { checkoutId, identity } from '../server/scopes.ts'
import { resolve } from 'node:path'

function setup(t: TestContext) {
  const cwd = resolve('.')
  const project = checkoutId(cwd, identity(cwd)!)
  const fixture = {
    now: 1000,
    screen: true,
    accessibility: true,
    current: true,
    approvals: 0,
    inputs: 0,
    dismissed: 0,
    token: 'first',
    window: 'main',
    focus: 'field',
    stop: () => {},
    confirm: async () => true,
    capture: async () => ({ text: 'mock', image: 'mock' }),
  }
  const current = (key: string) => fixture.current && key === project
  const control = desktopControl(
    {
      permissions: () => ({ screen: fixture.screen, accessibility: fixture.accessibility }),
      indicate(stop) {
        fixture.stop = stop
        return () => {
          fixture.dismissed++
        }
      },
      capture: () => fixture.capture(),
      foreground: () => ({
        name: 'Test',
        token: fixture.token,
        view: fixture.window + '-' + fixture.focus,
        path: 'Test.app',
      }),
      confirm: () => {
        fixture.approvals++
        return fixture.confirm()
      },
      input: () => {
        fixture.inputs++
      },
    },
    current,
    () => fixture.now,
  )
  const grants = appGrants(current, async () => '', [], control)
  const detach = attachApps(grants.host)
  t.after(() => {
    detach()
    grants.clear()
  })
  return { project, control, fixture, call: (write = true) => computerCalls(cwd, write)!, grants }
}

const click = { action: 'click', x: 2, y: 3 }
const screen = { action: 'screen' }

test('control is default off, writable, checkout-bound and limited to new jobs', async (t) => {
  const { fixture, control, call, project } = setup(t)
  const old = call()
  assert.equal((await old('disabled', screen)).success, false)
  fixture.screen = false
  assert.throws(() => control.start(project))
  fixture.screen = true
  assert.throws(() => control.start('other'))
  control.start(project)
  assert.throws(() => control.start(project))
  assert.equal(control.bind('other', 'elsewhere'), undefined)
  assert.equal((await old('old', screen)).success, false)
  assert.equal((await call(false)('read', screen)).success, false)
  const run = call()
  assert.equal((await run('capture', screen)).image, 'mock')
  for (const bad of [
    { ...click, x: -1 },
    { ...click, mods: ['cmd'] },
    { action: 'type', text: 'a\nb' },
    { action: 'key', key: 'command' },
    { action: 'scroll', lines: 31 },
    { action: 'grant' },
    { action: 'shell' },
  ])
    assert.equal((await run('bad', bad)).success, false)
  assert.equal(fixture.approvals, 0)
  assert.match((await run('consent', click)).text, /Approved/)
  assert.equal(fixture.inputs, 0)
  assert.equal((await run('no-view', click)).success, false)
  await run('fresh', screen)
  assert.equal((await run('input', click)).success, true)
  assert.equal((await run('input', click)).success, false)
  await run('fresh2', screen)
  assert.equal((await run('next', { action: 'type', text: 'Hello' })).success, true)
  assert.equal(fixture.inputs, 2)
  assert.equal(fixture.approvals, 1)
  fixture.token = 'replacement'
  await run('replacement-view', screen)
  fixture.confirm = async () => false
  assert.equal((await run('new', click)).success, false)
  assert.equal(fixture.approvals, 2)
  assert.equal(fixture.dismissed, 1)
  assert.equal(control.status(project).expiresAt, null)
})

test('expiry, OS revocation, checkout change and menu stop invalidate the original job', async (t) => {
  const { fixture, control, call, project, grants } = setup(t)
  for (const stop of [
    () => {
      fixture.now += 600000
    },
    () => {
      fixture.accessibility = false
    },
    () => {
      fixture.current = false
    },
    () => fixture.stop(),
    () => grants.clear(),
  ]) {
    control.start(project)
    const run = call()
    stop()
    assert.equal((await run('stale', screen)).success, false)
    fixture.accessibility = true
    fixture.current = true
    assert.equal(control.status(project).expiresAt, null)
    control.start(project)
    assert.equal((await run('again', screen)).success, false)
    assert.equal(JSON.parse((await run('list', { action: 'list' })).text).fullAccess, undefined)
    control.stop()
  }
})

test('pending dialogs and screenshots cannot cross stop, cancellation or regrant', async (t) => {
  const { fixture, control, call, project } = setup(t)
  control.start(project)
  const run = call()
  const consent = deferred<boolean>()
  fixture.confirm = () => consent.promise
  await run('first', screen)
  const pending = run('input', click)
  assert.equal((await run('busy', click)).success, false)
  fixture.stop()
  control.start(project)
  assert.equal((await call()('other', screen)).success, true)
  consent.resolve(true)
  assert.equal((await pending).success, false)
  assert.equal(fixture.inputs, 0)
  const capture = deferred<{ text: string; image: string }>()
  fixture.capture = () => capture.promise
  let live = true
  const result = call()('screen', screen, () => live)
  live = false
  capture.resolve({ text: 'secret', image: 'hidden' })
  assert.equal((await result).image, undefined)
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

test('each input consumes one job-specific view pinned to app, window, focus and time', async (t) => {
  const { fixture, control, call, project } = setup(t)
  control.start(project)
  const run = call()
  await run('consent-screen', screen)
  fixture.confirm = async () => {
    fixture.window = 'after-prompt'
    return true
  }
  assert.match((await run('prompt', click)).text, /Approved/)
  assert.equal(fixture.inputs, 0)
  let n = 0
  for (const change of [
    () => {
      fixture.window = 'second'
    },
    () => {
      fixture.focus = 'other-field'
    },
    () => {
      fixture.now += 15000
    },
    () => {
      fixture.token = 'different'
    },
  ]) {
    assert.equal((await run(String(++n), screen)).success, true)
    change()
    assert.equal((await run(String(++n), click)).success, false)
  }
  assert.equal(fixture.approvals, 1)
  fixture.token = 'first'
  await run('view', screen)
  assert.equal((await call()('different-job', click)).success, false)
  await run('new-view', screen)
  assert.equal((await run('once', click)).success, true)
  assert.equal((await run('twice', click)).success, false)
  const deferredCapture = deferred<{ text: string; image: string }>()
  fixture.capture = () => deferredCapture.promise
  const pending = run('pending', screen)
  fixture.focus = 'moved-during-capture'
  deferredCapture.resolve({ text: 'mock', image: 'mock' })
  assert.equal((await pending).success, false)
  assert.equal((await run('stale', click)).success, false)
  assert.equal(fixture.inputs, 1)
})
