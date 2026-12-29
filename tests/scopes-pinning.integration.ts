// Load the toast library before installing the minimal browser globals.
import 'sonner'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { rootBinding } from '../shared/scopes.ts'
import { startFactory } from '../server/service.ts'

test('only unbound pages can discover a root, with one in-flight attempt and safe retries', async () => {
  const binding = rootBinding(null)
  assert.throws(binding.pin, /identity/)
  await assert.rejects(
    binding.bind(async () => ({ rootPin: '' })),
    /identity/,
  )
  let attempts = 0
  const discover = async () => {
    attempts++
    return { rootPin: 'a'.repeat(24) }
  }
  await Promise.all([binding.bind(discover), binding.bind(discover)])
  assert.equal(attempts, 1)
  assert.equal(await binding.bind(async () => ({ rootPin: 'b'.repeat(24) })), 'a'.repeat(24))
  await assert.rejects(rootBinding('').bind(discover), /identity/)
  assert.equal(attempts, 1)
})

test('same-port restart cannot retarget browser writes, switches, launches or reloads', async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-pinning-')))
  const [first, second] = ['one', 'two'].map((folder) => {
    const path = join(temp, folder, 'same-name')
    mkdirSync(path, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main', path], {
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    })
    return path
  })
  const env = { ...process.env }
  process.env.FACTORY_PROJECTS = second
  function start(cwd: string, port: number, ephemeral = false) {
    // Returning to the original service must also restore the original data.
    process.env.FACTORY_DB = ephemeral
      ? ':memory:'
      : join(temp, cwd === first ? 'first.sqlite' : 'second.sqlite')
    return startFactory(cwd, port, resolve('dist'), resolve('tests/fixtures/codex'))
  }
  let server: Awaited<ReturnType<typeof start>>
  const fetchLocal = globalThis.fetch
  const saved = new Map<string, PropertyDescriptor | undefined>()
  function stub(name: string, value: unknown) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { value, configurable: true })
  }
  t.after(() => {
    server?.close()
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
    for (const key of ['FACTORY_DB', 'FACTORY_PROJECTS']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
    rmSync(temp, { recursive: true, force: true })
  })
  server = await start(first, 0)
  const origin = server.url
  const port = Number(new URL(origin).port)
  const location = new URL(origin)
  const browserFetch = (path: string, options: RequestInit) =>
    fetchLocal(origin + path, {
      ...options,
      headers: { ...options.headers, Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
    })
  const browser = new EventTarget()
  stub('window', browser)
  const canLeave = () => browser.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  stub('fetch', browserFetch)
  stub('document', { querySelector: () => true })
  stub('location', Object.assign(location, { reload: () => {} }))
  stub('history', {
    replaceState: (_: unknown, __: unknown, path: string) => {
      location.href = new URL(path, origin).href
    },
  })
  let page = 0
  async function open(): Promise<typeof import('../src/workspace/storage.ts')> {
    return import('../src/workspace/storage.ts?page=' + ++page)
  }
  const tab = await open()
  const unpinned = await browserFetch('/api/state', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Factory': '1',
      'X-Factory-Workspace': 'root',
    },
    body: '{}',
  })
  assert.equal(unpinned.status, 409)
  await tab.hydrate()
  const pin = tab.headers['X-Factory-Root']
  assert.equal(new URLSearchParams(location.hash.slice(1)).get('root'), pin)
  const { choices } = await tab.request<import('../shared/scopes.ts').ScopeList>('projects', {
    action: 'list',
  })
  const other = choices.find((c) => c.path === second)!
  assert.notEqual(other.id, 'root')
  tab.persist('projects', ['original'])
  await tab.switchWorkspace(other.id)
  const linked = await open()
  await linked.hydrate()
  assert.equal(linked.headers['X-Factory-Root'], pin)
  assert.equal((await linked.request<{ cwd: string }>('info')).cwd, second)
  assert.deepEqual(linked.stored('projects', []), [])
  await linked.switchWorkspace('root')
  const original = await open()
  await original.hydrate()
  assert.deepEqual(original.stored('projects', []), ['original'])
  const pinned = location.href
  server.close()
  server = await start(second, port)
  await assert.rejects(original.switchWorkspace('root'), /Workspace changed/)
  await assert.rejects((await open()).hydrate(), /Workspace changed/)
  await assert.rejects(linked.request('info'), /Workspace changed/)
  original.persist('projects', ['stale'])
  await assert.rejects(original.flushWrites(), /Workspace changed/)
  for (const [api, body] of [
    ['projects', { action: 'list' }],
    ['projects', { action: 'create', branch: 'stale', head: 'a'.repeat(40) }],
    ['start', { prompt: 'blocked' }],
    ['events', { id: 'stale' }],
  ] as const)
    await assert.rejects(original.request(api, body), /Workspace changed/)
  assert.equal(location.href, pinned)
  location.hash = ''
  const fresh = await open()
  await fresh.hydrate()
  assert.notEqual(fresh.headers['X-Factory-Root'], pin)
  assert.deepEqual(fresh.stored('projects', []), [])
  server.close()
  server = await start(first, port)
  await original.flushWrites()
  assert.deepEqual((await original.request<{ projects: string[] }>('state')).projects, ['stale'])
  // Another writer clears the same collection in the same database.
  location.hash = new URL(pinned).hash
  const same = await open()
  await same.hydrate()
  same.persist('projects', [])
  await same.flushWrites()
  assert.equal(canLeave(), true)
  original.persist('projects', ['must not repopulate a reset database'])
  await assert.rejects(original.flushWrites(), /newer version/)
  assert.equal(canLeave(), false, 'protect the rejected edit until the operator decides')
  await original.resolveChanges(original.recovery.conflicts(), false)
  assert.equal(canLeave(), true, 'explicit discard permits the reload')
  assert.deepEqual((await original.request<{ projects?: string[] }>('state')).projects, [])
  server.close()
  server = await start(first, port, true)
  await assert.rejects(original.request('state'), /Workspace changed/)
  server.close()
  renameSync(first, first + '.old')
  renameSync(second, first)
  // The existing file belongs to the old checkout. Even when the operator
  // starts with a clean database, the previous tab must still be rejected.
  await assert.rejects(start(first, port), /different checkout/)
  server = await start(first, port, true)
  await assert.rejects(original.request('state'), /Workspace changed/)
})
