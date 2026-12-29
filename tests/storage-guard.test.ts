import { backupFlow } from '../src/workspace/backupFlow.ts'
import 'sonner'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'

let instance = 0
// Exercise the actual renderer module with an isolated window and no service.
async function renderer(
  t: TestContext,
  send: (path: string, payload: { key?: string; action?: string }) => Promise<Response>,
) {
  const browser = new EventTarget()
  const canLeave = () => browser.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const location = Object.assign(new URL('http://localhost/#root=' + 'a'.repeat(24)), {
    reload: () => {},
  })
  const reloads: string[] = []
  location.reload = () => {
    assert.equal(canLeave(), true)
    reloads.push(location.hash)
  }
  for (const [key, value] of Object.entries({
    window: browser,
    document: { querySelector: () => true },
    location,
    history: {
      replaceState: (_: unknown, __: unknown, url: string) =>
        (location.href = new URL(url, location).href),
    },
    fetch: (path: string, opts: RequestInit) => send(path, JSON.parse(String(opts.body))),
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const storage: typeof import('../src/workspace/storage.ts') = await import(
    '../src/workspace/storage.ts?guard=' + ++instance
  )
  return { storage, canLeave, reloads, location }
}
const ok = () => Response.json({ revision: '1' })
const conflict = () =>
  Response.json({ phase: 'conflict', current: ['remote'], revision: '2' }, { status: 409 })
test('queued, in-flight, failed and retrying edits guard unload until every key is saved', async (t) => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  let phase: 'offline' | 'disk' | 'retry' = 'offline'
  const { storage, canLeave } = await renderer(t, async (_, body) => {
    if (body.key !== 'projects') return ok()
    if (phase === 'offline') throw new TypeError('connection lost')
    if (phase === 'disk') return Response.json({ error: 'disk full' }, { status: 500 })
    await wait
    return ok()
  })
  assert.equal(canLeave(), true)
  storage.persist('projects', ['a'])
  assert.equal(canLeave(), false)
  await assert.rejects(storage.flushWrites(), /connection lost/)
  assert.equal(canLeave(), false)
  phase = 'disk'
  storage.persist('team', [])
  await assert.rejects(storage.flushWrites(), /disk full/)
  assert.deepEqual(storage.unsavedChanges(), { projects: ['a'] })
  assert.equal(canLeave(), false)
  phase = 'retry'
  const retry = storage.flushWrites()
  await Promise.resolve()
  assert.equal(canLeave(), false)
  release()
  await retry
  assert.equal(canLeave(), true)
})
test('only confirmed conflict snapshots may bypass the guard for a deliberate reload', async (t) => {
  let diskFull = true
  const { storage, canLeave, reloads, location } = await renderer(t, async (_, body) => {
    if (body.key === 'projects') return conflict()
    if (diskFull) throw Error('disk full')
    return ok()
  })
  storage.persist('projects', ['mine'])
  await assert.rejects(storage.flushWrites(), /newer version/)
  const old = storage.recovery.conflicts()
  storage.persist('team', [])
  await assert.rejects(storage.resolveChanges(old, false), /Other changes/)
  assert.equal(canLeave(), false)
  diskFull = false
  await assert.rejects(storage.flushWrites(), /newer version/)
  await assert.rejects(storage.resolveChanges(old, false), /Other changes/)
  const reload = location.reload
  location.reload = () => {
    throw Error('reload denied')
  }
  await assert.rejects(storage.resolveChanges(storage.recovery.conflicts(), false), /reload denied/)
  assert.equal(canLeave(), false)
  location.reload = reload
  await storage.resolveChanges(storage.recovery.conflicts(), false)
  assert.equal(reloads.length, 1)
  assert.equal(canLeave(), true)
  storage.persist('team', [])
  assert.equal(canLeave(), false)
})
test('failed merge keeps the unload guard and a successful retry allows reload', async (t) => {
  let phase: 'conflict' | 'offline' | 'saved' = 'conflict'
  const { storage, canLeave, reloads } = await renderer(t, async () => {
    if (phase === 'conflict') return conflict()
    if (phase === 'offline') throw Error('offline')
    return ok()
  })
  storage.persist('projects', ['local'])
  await assert.rejects(storage.flushWrites())
  const reviewed = storage.recovery.conflicts()
  phase = 'offline'
  await assert.rejects(storage.resolveChanges(reviewed, true), /offline/)
  assert.equal(canLeave(), false)
  phase = 'saved'
  await storage.resolveChanges(reviewed, true)
  assert.equal(reloads.length, 1)
})
test('checkout switch flushes edits queued during preflight and rejects disk failure before changing the URL', async (t) => {
  let offline = true
  const view = await renderer(t, async (path) => {
    if (path === '/api/info') view.storage.persist('projects', ['late'])
    else if (offline) throw Error('disk full')
    return ok()
  })
  const { storage, location, canLeave, reloads } = view
  const original = location.hash
  await assert.rejects(storage.switchWorkspace('target'), /disk full/)
  assert.equal(location.hash, original)
  assert.equal(canLeave(), false)
  offline = false
  await storage.switchWorkspace('target')
  assert.equal(canLeave(), true)
  assert.match(reloads[0], /workspace=target/)
})
test('backup creation waits for persistence, and a failed flush remains safely retryable', async (t) => {
  const calls: string[] = []
  let online = false
  const { storage, canLeave } = await renderer(t, async () => {
    if (!online) throw Error('offline')
    calls.push('saved')
    return ok()
  })
  const file = { id: 'one', created: 1, path: 'backup.sqlite', bytes: 10 }
  const backups = backupFlow({
    list: async () => ({
      phase: 'ready',
      databaseBytes: 10,
      availableBytes: 100,
      reserveBytes: 1,
      busy: false,
      backups: [file],
    }),
    flush: storage.flushWrites,
    write: async (request) => {
      calls.push(request.action)
      return {
        phase: request.action === 'create' ? 'created' : 'recovered',
        file: { ...file, id: request.requestId },
        jobs: 0,
        events: 0,
        goals: 0,
        interrupted: 0,
      }
    },
  })
  await backups.send({ type: 'refresh' })
  storage.persist('projects', ['mine'])
  await backups.send({ type: 'create' })
  assert.equal(backups.snapshot().phase, 'save-failed')
  assert.equal(canLeave(), false)
  assert.deepEqual(calls, [])
  online = true
  await backups.send({ type: 'retry' })
  assert.deepEqual(calls, ['saved', 'create'])
  assert.equal(canLeave(), true)
  online = false
  storage.persist('projects', ['next'])
  await backups.send({ type: 'recover', id: file.id })
  assert.deepEqual(calls, ['saved', 'create', 'recover'])
  assert.equal(canLeave(), false)
  await assert.rejects(storage.flushWrites(), /offline/)
})

test('reference refresh rejects cancelled, superseded and unversioned reads before adopting a new revision', async (t) => {
  const first = [{ id: 'one', kind: 'Knowledge' as const, name: 'Limit', body: 'Before' }]
  const later = [{ ...first[0], body: 'After' }]
  let version: string | undefined
  let writes = 0
  const { storage } = await renderer(t, async (_, payload) => {
    if (payload.key) {
      writes++
      return ok()
    }
    return Response.json(
      { library: later },
      { headers: { 'X-Factory-Revisions': JSON.stringify({ library: version }) } },
    )
  })
  storage.persist('library', first)
  const controller = new AbortController()
  const applied: unknown[] = []
  const refresh = (current = true, signal = controller.signal) =>
    storage.refreshKnowledge(
      first,
      signal,
      () => current,
      (rows) => applied.push(rows),
    )
  await assert.rejects(refresh(), /verify the saved library/)
  version = '2'
  await assert.rejects(refresh(false), /local library changed/)
  await assert.rejects(refresh(true, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(storage.recovery.revision('library'), '1')
  assert.equal(storage.stored('library', []), first)
  assert.equal(applied.length, 0)
  await refresh()
  await assert.rejects(refresh(), /local library changed/)
  assert.deepEqual(applied, [later])
  assert.equal(storage.recovery.revision('library'), '2')
  assert.deepEqual(storage.stored('library', []), later)
  assert.equal(writes, 1)
})

test('only the exact conflicting edit is excluded from single-collection retry', async (t) => {
  let phase: 'conflict' | 'offline' | 'saved' = 'conflict'
  let calls = 0
  const { storage, canLeave } = await renderer(t, async () => {
    calls++
    if (phase === 'conflict') return conflict()
    if (phase === 'offline') return Response.json({ error: 'disk full' }, { status: 507 })
    return ok()
  })
  const { saveStatus, recovery } = storage
  storage.persist('projects', ['first'], 'inline')
  await assert.rejects(storage.flushWrites(), /newer version/)
  const reviewed = recovery.conflicts()
  const previous = calls
  saveStatus.retry('projects')
  assert.equal(saveStatus.snapshot()[0].phase, 'failed')
  assert.equal(calls, previous)
  phase = 'offline'
  storage.persist('projects', ['newest'], 'inline')
  await assert.rejects(storage.flushWrites(), /disk full/)
  assert.equal(saveStatus.conflicted('projects'), false)
  assert.equal(canLeave(), false)
  await assert.rejects(storage.resolveChanges(reviewed, false), /Other changes/)
  phase = 'saved'
  saveStatus.retry('projects')
  assert.equal(saveStatus.snapshot()[0].phase, 'saving')
  await storage.flushWrites()
  assert.equal(canLeave(), true)
  assert.equal(recovery.conflicts().length, 0)
})
