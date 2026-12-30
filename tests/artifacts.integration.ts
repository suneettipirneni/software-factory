import assert from 'node:assert/strict'
import {
  mkdtempSync,
  realpathSync,
  symlinkSync,
  linkSync,
  rmSync,
  writeFileSync,
  truncateSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { openStore } from '../server/storage.ts'

test('artifact snapshots survive restart and stay bound to their session and project', async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'factory-artifacts-')))
  const file = join(cwd, '.test.sqlite')
  let db = openStore(cwd, file)
  t.after(() => {
    db.close()
    rmSync(cwd, { recursive: true, force: true })
  })
  const job = crypto.randomUUID()
  const scope = { job, repo: 'shop', source: 150 }
  db.start(job, 'read-only', {
    origin: { repo: 'shop', source: 150, reporter: 'Tester' },
    access: 'read-only',
    prompt: 'Verify',
    effort: 'medium',
  })
  const path = 'example.bin',
    caption = 'Snapshot'
  const bytes = Buffer.from([0, 255, 12, 35])
  writeFileSync(join(cwd, path), bytes)
  const publish = (call: string, name = path) =>
    db.attachArtifact(job, call, { path: name, caption }, () => {})
  const saved = await publish('call')
  await assert.rejects(publish('call'))
  const request = { ...scope, artifact: saved.id }
  writeFileSync(join(cwd, path), 'changed')
  writeFileSync(join(cwd, '.env'), 'secret')
  symlinkSync(path, join(cwd, 'link'))
  for (const name of [
    'link',
    '.env',
    '../example.bin',
    '/etc/hosts',
    'example.bin/.',
    './example.bin',
  ])
    await assert.rejects(publish(name, name))
  linkSync(join(cwd, path), join(cwd, 'hardlink'))
  await assert.rejects(publish('link', 'hardlink'))
  writeFileSync(join(cwd, 'large'), '')
  truncateSync(join(cwd, 'large'), 16 * 1024 * 1024 + 1)
  await assert.rejects(publish('large', 'large'))
  let n = 0
  await assert.rejects(db.attachArtifact(job, 'late', { path: 'large', caption }, () => {}))
  writeFileSync(join(cwd, 'pending.txt'), 'draft')
  await assert.rejects(
    db.attachArtifact(job, 'late', { path: 'pending.txt', caption }, () => {
      if (++n === 2) throw Error('Canceled')
    }),
    /Canceled/,
  )
  assert.deepEqual(db.readArtifacts(scope), [saved])
  db.append(job, 0, '{"type":"turn.completed"}', undefined, 'completed')
  await assert.rejects(publish('after', 'pending.txt'), /ended/)
  db.close()
  db = openStore(cwd, file)
  assert.deepEqual(db.readArtifacts(request), { meta: saved, base64: bytes.toString('base64') })
  for (const patch of [
    { repo: 'other' },
    { source: 1 },
    { job: crypto.randomUUID() },
    { artifact: crypto.randomUUID() },
  ])
    assert.throws(() => db.readArtifacts({ ...request, ...patch }))
})
