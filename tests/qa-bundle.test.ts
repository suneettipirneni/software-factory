import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, realpath, mkdir, writeFile, symlink, link, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { captureBundle } from '../server/production/qaBundle.ts'

test('each reviewer build is frozen, excludes unrelated files and rejects linked artifacts', async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'qa-build-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dist = join(root, 'A', 'dist')
  await mkdir(join(dist, 'assets'), { recursive: true })
  await writeFile(join(dist, 'index.html'), 'original')
  await writeFile(join(dist, 'assets', 'app.js'), 'code')
  await writeFile(join(dist, 'assets', 'app.js.map'), 'source')
  const files = await captureBundle(root, 'A')
  await writeFile(join(dist, 'index.html'), 'replacement')
  assert.equal(files.get('/index.html')?.toString(), 'original')
  assert.deepEqual([...files.keys()].sort(), ['/assets/app.js', '/index.html'])
  await symlink(join(root, 'A'), join(root, 'B'), 'dir')
  await assert.rejects(captureBundle(root, 'B'))
  await link(join(dist, 'index.html'), join(dist, 'assets', 'private.js'))
  await assert.rejects(captureBundle(root, 'A'))
})
