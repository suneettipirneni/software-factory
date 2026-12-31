import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { appGrants } from '../desktop/computer.ts'
import { attachApps, computerCalls } from '../server/codex/computer.ts'
import { checkoutId, identity } from '../server/scopes.ts'

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-native-')))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const apps = join(root, 'Applications')
  const path = join(apps, 'Example.app')
  const binary = join(path, 'Contents/MacOS/app')
  mkdirSync(join(path, 'Contents/MacOS'), { recursive: true })
  writeFileSync(join(path, 'Contents/Info.plist'), 'fixture')
  writeFileSync(binary, 'fixture')
  const a = join(root, 'a'),
    b = join(root, 'b')
  mkdirSync(a)
  mkdirSync(b)
  const project = checkoutId(a, identity(a)!)
  const other = checkoutId(b, identity(b)!)
  const opened: string[] = []
  const access = appGrants(
    (id) => [project, other].includes(id),
    async (path) => {
      opened.push(path)
      return ''
    },
    [apps + '/'],
  )
  const detach = attachApps(access.host)
  t.after(detach)
  return { a, b, path, apps, binary, project, other, access, detach, opened }
}
test('a selected application opens once by opaque ID and cannot be passed files or arguments', async (t) => {
  const { a, b, path, project, access, opened } = setup(t)
  const call = computerCalls(a)!
  assert.equal((await call('list', { action: 'list' })).text, '{"apps":[]}')
  const {
    apps: [{ id }],
  } = access.choose(project, path)
  assert.equal(
    (await call('list2', { action: 'list' })).text,
    JSON.stringify({ apps: [{ id, name: 'Example' }] }),
  )
  const open = { action: 'open', id }
  for (const bad of [
    { ...open, path },
    { ...open, args: ['file'] },
    { action: 'choose', path },
    { ...open, id: path },
  ])
    assert.equal((await call('bad', bad)).success, false)
  assert.equal((await computerCalls(b)!('other', open)).success, false)
  assert.deepEqual(opened, [])
  const results = await Promise.all([call('open', open), call('open', open)])
  assert.ok(results.every((r) => r.success))
  assert.equal((await call('open', { ...open, id: crypto.randomUUID() })).success, false)
  access.revoke(project, id)
  assert.equal((await call('after', open)).success, false)
  const second = access.choose(project, path).apps[0].id
  access.clear()
  assert.deepEqual(access.status(project).apps, [])
  assert.equal((await call('closed', { action: 'open', id: second })).success, false)
  assert.deepEqual(opened, [path])
})
test('replaced apps, symlinks, inactive windows and changed checkout identities lose access', async (t) => {
  const { a, path, apps, binary, project, access, detach, opened } = setup(t)
  const call = computerCalls(a)!
  const id = access.choose(project, path).apps[0].id
  const alias = join(apps, 'Alias.app')
  symlinkSync(path, alias)
  assert.throws(() => access.choose(project, alias))
  assert.throws(() => access.choose(project, join(a, 'Example.app')))
  assert.throws(() => access.choose('bogus', path))
  writeFileSync(binary, 'different binary')
  assert.equal((await call('changed', { action: 'open', id })).success, false)
  assert.deepEqual(access.status(project).apps, [])
  access.choose(project, path)
  renameSync(a, a + '.old')
  mkdirSync(a)
  assert.equal((await call('changed-checkout', { action: 'list' })).success, false)
  renameSync(a, a + '.new')
  renameSync(a + '.old', a)
  const replacement = attachApps({ ...access.host })
  detach()
  assert.equal((await call('stale', { action: 'list' })).success, false)
  assert.ok(computerCalls(a))
  replacement()
  assert.equal(computerCalls(a), undefined)
  assert.deepEqual(opened, [])
})
