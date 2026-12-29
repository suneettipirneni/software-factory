import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { startFactory } from '../server/service.ts'
import { checkoutStore } from '../server/db/checkoutStore.ts'
import { checkoutId, identity } from '../server/scopes.ts'
import { workspaceRuntime } from '../server/runtime.ts'
import { openStore } from '../server/storage.ts'

test('a child checkout retains its pre-binding FACTORY_DB suffix across Git initialization', (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-child-')))
  const old = process.env.FACTORY_DB
  const db = join(temp, 'archive.sqlite')
  process.env.FACTORY_DB = db
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmSync(temp, { recursive: true, force: true })
  })
  const path = join(temp, 'web')
  mkdirSync(path)
  const id = checkoutId(path, identity(path)!)
  const legacy = openStore(path, db + '.' + id)
  legacy.save({ key: 'projects', value: ['existing'] })
  legacy.close()
  const git = join(path, '.git')
  mkdirSync(git)
  const open = () => {
    const key = identity(path)!
    return workspaceRuntime(
      checkoutId(path, key),
      { path, key },
      resolve('tests/fixtures/codex'),
      resolve('dist'),
      () => [],
    )
  }
  assert.notEqual(checkoutId(path, identity(path)!), id)
  const runtime = open()
  try {
    assert.deepEqual(runtime.storage.snapshot().projects, ['existing'])
  } finally {
    runtime.close()
  }
  renameSync(git, join(temp, 'old-git'))
  mkdirSync(git)
  assert.throws(open, /different checkout/)
})

test('an explicit database cannot leak its history when the operator opens a different checkout', async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-bound-')))
  const old = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(temp, 'archive.sqlite')
  const a = join(temp, 'a', 'web'),
    b = join(temp, 'b', 'web')
  for (const path of [a, b]) mkdirSync(path, { recursive: true })
  const open = (cwd: string) =>
    startFactory(cwd, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  let server = await open(a)
  t.after(() => {
    server?.close()
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmSync(temp, { recursive: true, force: true })
  })
  const request = (body: unknown) =>
    fetch(server.url + '/api/state', {
      method: 'POST',
      headers: { Origin: server.url, 'X-Factory': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  assert.equal((await request({ key: 'projects', value: ['original'] })).status, 200)
  server.close()
  await assert.rejects(async () => {
    server = await open(b)
  }, /different checkout/)
  server = await open(a)
  assert.deepEqual((await (await request({})).json()).projects, ['original'])
  server.close()
  // Initializing a repository in this workspace keeps its existing history.
  const git = join(a, '.git')
  mkdirSync(git)
  server = await open(a)
  assert.deepEqual((await (await request({})).json()).projects, ['original'])
  const key = identity(a)
  writeFileSync(join(git, 'HEAD'), 'ref: refs/heads/feature\n')
  assert.equal(identity(a), key)
  renameSync(git, join(a, '.old-git'))
  mkdirSync(git)
  assert.notEqual(identity(a), key)
  assert.equal((await request({})).ok, false)
  server.close()
  await assert.rejects(async () => {
    server = await open(a)
  }, /different checkout/)
})

test('replacing just .git creates separate default journals and preserves the original repository', (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-bound-')))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const folder = join(temp, 'web')
  const marker = join(folder, '.git')
  const moved = join(temp, 'old-git')
  mkdirSync(marker, { recursive: true })
  const open = () =>
    checkoutStore(folder, identity(folder)!, resolve('dist'), undefined, join(temp, 'profiles'))
  let db = open()
  const file = db.file
  db.save({ key: 'projects', value: ['original'] })
  db.close()
  renameSync(marker, moved)
  mkdirSync(marker)
  db = open()
  const replacement = db.file
  assert.notEqual(replacement, file)
  assert.equal(db.snapshot().projects, undefined)
  db.save({ key: 'projects', value: ['replacement'] })
  db.close()
  db = open()
  assert.equal(db.file, replacement)
  assert.deepEqual(db.snapshot().projects, ['replacement'])
  db.close()
  renameSync(marker, join(temp, 'new-git'))
  renameSync(moved, marker)
  db = open()
  assert.equal(db.file, file)
  assert.deepEqual(db.snapshot().projects, ['original'])
  db.close()
})
