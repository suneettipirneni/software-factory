import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { describeAsset, renderer, rendererManifest } from '../server/renderer.ts'
import { startFactory } from '../server/service.ts'

const script = 'assets/Goals-abcdefgh.js'
const shell = 'index.html'
function workspace(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-assets-')))
  const dist = join(root, 'dist')
  const dir = join(root, 'project')
  mkdirSync(dir)
  symlinkSync(resolve('server'), join(root, 'server'), 'dir')
  const previous = {
    FACTORY_DB: process.env.FACTORY_DB,
    FACTORY_PROJECTS: process.env.FACTORY_PROJECTS,
  }
  process.env.FACTORY_DB = ':memory:'
  process.env.FACTORY_PROJECTS = ''
  const servers: Awaited<ReturnType<typeof startFactory>>[] = []
  t.after(() => {
    for (const server of servers) server.close()
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
  })
  async function open() {
    const service = await startFactory(dir, 0, dist, resolve('tests/fixtures/codex'))
    servers.push(service)
    return service.url
  }
  function build(version: string) {
    mkdirSync(join(dist, 'assets'), { recursive: true })
    const rows = [
      [shell, '<head></head>' + version],
      [script, 'script ' + version],
      ['tester.webp', 'image ' + version],
    ].map(([name, body]) => {
      const bytes = Buffer.from(body)
      writeFileSync(join(dist, name), bytes)
      return describeAsset(name, bytes)
    })
    writeFileSync(join(dist, rendererManifest), JSON.stringify(rows))
    return rows
  }
  return { open, build, root, dist }
}

test('a running service keeps its own shell, lazy chunks and portraits across rebuilds', async (t) => {
  const { open, build, root, dist } = workspace(t)
  build('one')
  const a = await open()
  const shellResponse = await fetch(a)
  assert.equal(shellResponse.headers.get('cache-control'), 'no-store')
  assert.match(await shellResponse.text(), /factory-server.*one/)
  renameSync(dist, join(root, 'original'))
  const lazy = await fetch(a + '/' + script)
  assert.equal(lazy.headers.get('content-type'), 'application/javascript')
  assert.match(lazy.headers.get('cache-control')!, /immutable/)
  assert.equal(await lazy.text(), 'script one')
  build('two')
  const b = await open()
  for (const [url, version] of [
    [a, 'one'],
    [b, 'two'],
  ]) {
    assert.match(await (await fetch(url)).text(), new RegExp(version + '$'))
    assert.equal(await (await fetch(url + '/' + script)).text(), 'script ' + version)
    assert.equal(await (await fetch(url + '/tester.webp')).text(), 'image ' + version)
    for (const name of [
      rendererManifest,
      'assets/unlisted.js',
      'private.sqlite',
      'assets/a.js.map',
      'assets/%2e%2e%2ffactory.svg',
    ]) {
      const res = await fetch(url + '/' + name)
      assert.equal(res.status, 404)
      assert.equal(res.headers.get('cache-control'), 'no-store')
    }
  }
})

test('a mixed build is never published, APIs stay available and the next request recovers', async (t) => {
  const { open, build, dist } = workspace(t)
  const url = await open()
  assert.equal((await fetch(url)).status, 503)
  build('one')
  writeFileSync(join(dist, script), 'script two')
  for (const response of await Promise.all([fetch(url), fetch(url + '/' + script)])) {
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('retry-after'), '1')
    assert.ok(!(await response.text()).includes(dist))
  }
  const info = await fetch(url + '/api/info', {
    method: 'POST',
    headers: { Origin: url, 'Content-Type': 'application/json', 'X-Factory': '1' },
    body: '{}',
  })
  assert.equal(info.status, 200)
  build('two')
  assert.equal(await (await fetch(url + '/' + script)).text(), 'script two')
  assert.match(await (await fetch(url)).text(), /two$/)
})

test('invalid paths, duplicate names, oversize entries and symlinks cannot supply a renderer', async (t) => {
  const { build, dist, root } = workspace(t)
  const rows = build('one')
  const ui = renderer(dist)
  const manifest = join(dist, rendererManifest)
  for (const extra of [
    rows[0],
    { ...rows[1], name: 'assets/../secret.js' },
    { ...rows[1], name: 'assets/huge.js', size: 70 * 1024 * 1024 },
  ]) {
    writeFileSync(manifest, JSON.stringify([...rows, extra]))
    await assert.rejects(ui.read(shell), /Invalid renderer/)
  }
  build('one')
  renameSync(join(dist, script), join(root, 'outside'))
  symlinkSync(join(root, 'outside'), join(dist, script))
  await assert.rejects(ui.read(script), /Incomplete asset/)
  assert.equal(await ui.read('../outside'), undefined)
  ui.close()
})

test('concurrent reads share the snapshot and closing during capture cannot republish it', async (t) => {
  const { build, dist } = workspace(t)
  build('one')
  const a = renderer(dist)
  const [first, second] = await Promise.all([a.read(script), a.read(script)])
  assert.ok(first)
  assert.strictEqual(first, second)
  const b = renderer(dist)
  const pending = b.read(shell)
  b.close()
  assert.equal(await pending, undefined)
  assert.equal(await b.read(script), undefined)
  a.close()
  assert.equal(await a.read(shell), undefined)
})
