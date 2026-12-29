import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { startFactory } from '../server/service.ts'
import type { ScopeList } from '../shared/scopes.ts'
import type { WorkspaceHealth } from '../shared/workspaceHealth.ts'

async function fixture(t: TestContext, memory = false) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-health-')))
  const root = join(temp, 'sensitive-root')
  const child = join(temp, 'sensitive-other')
  const file = join(temp, 'sensitive-journal.sqlite')
  const env = { FACTORY_DB: process.env.FACTORY_DB, FACTORY_PROJECTS: process.env.FACTORY_PROJECTS }
  let server: Awaited<ReturnType<typeof startFactory>>
  t.after(() => {
    server?.close()
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    rmSync(temp, { recursive: true, force: true })
  })
  for (const dir of [root, child]) {
    mkdirSync(dir)
    writeFileSync(join(dir, 'private-file'), 'private-content')
  }
  process.env.FACTORY_DB = memory ? ':memory:' : file
  process.env.FACTORY_PROJECTS = child
  server = await startFactory(root, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  function post(api: string, body: unknown, scope = 'root', pin?: string) {
    return fetch(server.url + '/api/' + api, {
      method: 'POST',
      headers: {
        Origin: server.url,
        'Sec-Fetch-Site': 'same-origin',
        'X-Factory': '1',
        'Content-Type': 'application/json',
        'X-Factory-Workspace': scope,
        ...(pin === undefined ? {} : { 'X-Factory-Root': pin }),
      },
      body: JSON.stringify(body),
    })
  }
  const info = await post('info', {})
  assert.equal(info.status, 200)
  const pin: string = (await info.json()).rootPin
  const list: ScopeList = await (await post('projects', { action: 'list' }, 'root', pin)).json()
  const id = list.choices.find((c) => c.path === child)!.id
  const health = (scope = 'root', body: unknown = { action: 'status' }) =>
    post('workspace-health', body, scope, pin)
  return { root, child, id, file, temp, pin, post, health, close: server.close }
}

async function response(res: Response, status: number) {
  assert.equal(res.status, status)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const text = await res.text()
  assert.doesNotMatch(text, /sensitive-|private-file|private-content|factory-health-/)
  const result = JSON.parse(text)
  if (status !== 200) {
    assert.deepEqual(Object.keys(result), ['error'])
    assert.equal(typeof result.error, 'string')
  }
  return result
}

async function healthy(res: Response, memory = false) {
  const result: WorkspaceHealth = await response(res, 200)
  assert.deepEqual(Object.keys(result).sort(), ['checkedAt', 'disk', 'journal'])
  assert.deepEqual(result.journal, { phase: 'clear', pending: 0 })
  assert.ok(Number.isSafeInteger(result.checkedAt) && result.checkedAt > 0)
  assert.deepEqual(Object.keys(result.disk).sort(), ['checkout', 'journal'])
  if (memory) assert.deepEqual(result.disk.journal, { phase: 'memory' })
  for (const volume of memory
    ? [result.disk.checkout]
    : [result.disk.checkout, result.disk.journal]) {
    assert.equal(volume.phase, 'available')
    assert.deepEqual(Object.keys(volume).sort(), ['availableBytes', 'phase', 'totalBytes'])
    assert.ok(volume.totalBytes > 0 && volume.availableBytes >= 0)
  }
}

test('health status is scoped to the requested checkout and makes no SQLite changes or jobs', async (t) => {
  const { root, child, id, file, temp, health, post, pin } = await fixture(t)
  const info = await post('info', {}, id, pin)
  assert.equal((await info.json()).cwd, child)
  const dbs = [file, file + '.' + id].map((path) => new DatabaseSync(path, { readOnly: true }))
  const snapshot = () =>
    dbs.map((db) => [
      db.prepare('PRAGMA data_version').get(),
      db.prepare('SELECT count(*) AS jobs FROM jobs').get()?.jobs,
    ])
  const paths: string[] = []
  const original = fs.statfs
  const spy = t.mock.method(fs, 'statfs', async (path: string) => {
    paths.push(path)
    return original(path)
  })
  syncBuiltinESMExports()
  try {
    const before = snapshot()
    assert.ok(before.every(([, count]) => count === 0))
    for (const [scope, expected] of [
      ['root', root],
      [id, child],
    ]) {
      paths.length = 0
      await healthy(await health(scope))
      assert.deepEqual(paths.sort(), [expected, temp].sort())
      await healthy(await health(scope, { action: 'retry-journal' }))
    }
    assert.deepEqual(snapshot(), before)
    assert.deepEqual(readdirSync(child), ['private-file'])
    assert.deepEqual(readdirSync(root), ['private-file'])
  } finally {
    spy.mock.restore()
    syncBuiltinESMExports()
    for (const db of dbs) db.close()
  }
})

test('invalid operations, missing or wrong browser pin and unknown checkouts are rejected', async (t) => {
  const { health, post, pin } = await fixture(t)
  for (const body of [
    null,
    {},
    [],
    { action: 'repair' },
    { action: 'status', path: 'private-file' },
    { action: 'retry-journal', id: 'private-content' },
  ]) {
    await response(await health('root', body), 400)
  }
  for (const scope of ['unknown', '0'.repeat(24)]) await response(await health(scope), 400)
  for (const action of ['status', 'retry-journal']) {
    for (const key of [undefined, pin + 'wrong'])
      await response(await post('workspace-health', { action }, 'root', key), 409)
  }
  await healthy(await health())
})

test('a malformed request cannot initialize another checkout or create its journal', async (t) => {
  const { temp, id, health } = await fixture(t)
  const before = readdirSync(temp)
  await response(await health(id, { action: 'status', repair: true }), 400)
  assert.deepEqual(readdirSync(temp), before)
})

test('in-memory health reports the checkout disk and no journal volume', async (t) => {
  const { health, temp } = await fixture(t, true)
  const files = readdirSync(temp)
  await healthy(await health(), true)
  await healthy(await health('root', { action: 'retry-journal' }), true)
  assert.deepEqual(readdirSync(temp), files)
})

// Interleave the replacement after a real filesystem probe, before the service
// can publish its result. No sleeps or assumptions about filesystem latency.
function duringProbe(t: TestContext, dir: string, change: () => void) {
  const original = fs.statfs
  let fired = false
  const spy = t.mock.method(fs, 'statfs', async (path: string) => {
    const stats = await original(path)
    if (!fired && path === dir) {
      fired = true
      change()
    }
    return stats
  })
  syncBuiltinESMExports()
  t.after(() => {
    spy.mock.restore()
    syncBuiltinESMExports()
    assert.ok(fired)
  })
}

test('a replaced checkout cannot receive the old in-flight health result', async (t) => {
  const { health, id, child } = await fixture(t)
  duringProbe(t, child, () => {
    renameSync(child, child + '.old')
    mkdirSync(child)
  })
  await response(await health(id), 400)
})

test('a changed root invalidates in-flight sibling health even if the sibling stays valid', async (t) => {
  const { health, id, root, child } = await fixture(t)
  duringProbe(t, child, () => {
    renameSync(root, root + '.old')
    mkdirSync(root)
  })
  await response(await health(id), 400)
})

test('a lost journal does not leak its filesystem path through health errors', async (t) => {
  const { health, file, root } = await fixture(t)
  duringProbe(t, root, () => renameSync(file, file + '.old'))
  await response(await health(), 400)
  await response(await health('root', { action: 'retry-journal' }), 400)
})

test('closing the service during the volume read cannot publish a stale result', async (t) => {
  const { health, root, close } = await fixture(t, true)
  duringProbe(t, root, close)
  await assert.rejects(health(), /fetch failed|socket|closed/i)
})
