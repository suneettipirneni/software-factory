import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { checkoutStore } from '../server/db/checkoutStore.ts'
import { workspaceRuntime } from '../server/runtime.ts'
import { requireCapacity, reserveBytes } from '../server/db/backupFile.ts'
import { identity } from '../server/scopes.ts'
import { openStore } from '../server/storage.ts'

function workspace(t: TestContext) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'factory-backups-')))
  const path = join(base, 'project')
  mkdirSync(path)
  const key = identity(path)!
  const original = process.env.FACTORY_DB
  const database = join(base, 'journal.sqlite')
  process.env.FACTORY_DB = database
  const runtime = workspaceRuntime(
    'root',
    { path, key },
    resolve('tests/fixtures/codex'),
    resolve('dist'),
    () => [],
  )
  t.after(() => {
    runtime.close()
    if (original === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = original
    rmSync(base, { recursive: true, force: true })
  })
  return { base, path, key, database, ...runtime }
}
const create = () => ({ action: 'create', requestId: randomUUID() })

test('live WAL recovery preserves the job, events and collection without altering the open database', async (t) => {
  const { path, key, database, backups, storage } = workspace(t)
  const initial = await backups({ action: 'list' })
  assert.equal(initial.phase, 'ready')
  assert.ok(initial.databaseBytes > 0)
  assert.deepEqual(initial.backups, [])
  storage.save({ key: 'friction', value: [] })
  storage.save({
    key: 'tasks',
    value: [
      {
        id: 1,
        title: 'A',
        repo: 'local/project',
        branch: 'main',
        seconds: 0,
        stage: 'Review',
        agent: 'Codex',
        source: 'Codex',
        job: 'active',
        resumable: true,
        entries: [],
      },
    ],
  })
  storage.start('active', 'read-only')
  storage.append('active', 0, 'first', 'thread', 'running')
  assert.ok(statSync(database + '-wal').size > 0)
  const op = create()
  const a = backups(op)
  const b = backups(op)
  await assert.rejects(backups(create()), /in progress/)
  const backup = await a
  assert.equal(backup.phase, 'created')
  assert.deepEqual(await b, backup)
  assert.equal(backup.jobs, 1)
  assert.equal(backup.events, 1)
  assert.equal(backup.interrupted, 1)
  storage.append('active', 1, 'later', 'thread', 'completed')
  assert.deepEqual(await backups(op), backup)
  const original = readFileSync(backup.file.path)
  assert.equal(existsSync(backup.file.path + '-wal'), false)
  assert.equal(statSync(backup.file.path).mode & 0o077, 0)
  assert.throws(() => checkoutStore(path, key, resolve('dist'), backup.file.path), /recovery copy/)
  const restore = { action: 'recover', id: backup.file.id, requestId: randomUUID() }
  const result = await backups(restore)
  assert.equal(result.phase, 'recovered')
  assert.deepEqual(await backups(restore), result)
  assert.notEqual(result.file.path, database)
  assert.notEqual(result.file.path, backup.file.path)
  await assert.rejects(backups({ ...restore, requestId: op.requestId }), /missing or changed/)
  const copy = openStore(path, result.file.path, undefined, key)
  try {
    assert.deepEqual(copy.snapshot().friction, [])
    assert.equal(copy.find('active')?.thread, null)
    assert.equal(copy.snapshot().tasks?.[0].resumable, false)
    assert.equal(copy.snapshot().tasks?.[0].recoveredJob, 'active')
    assert.equal(storage.snapshot().tasks?.[0].resumable, true)
    assert.equal(storage.find('active')?.thread, 'thread')
    assert.equal(copy.recover()[0].outcome, 'interrupted')
    assert.deepEqual(copy.events('active'), ['first'])
  } finally {
    copy.close()
  }
  assert.equal(storage.find('active')?.outcome, 'completed')
  assert.deepEqual(storage.events('active'), ['first', 'later'])
  assert.deepEqual(readFileSync(backup.file.path), original)
  const list = await backups({ action: 'list' })
  assert.equal(list.phase, 'ready')
  assert.deepEqual(list.backups, [backup.file])
})

test('offline recovery after the original database is unavailable requires the original checkout', async (t) => {
  const { base, path, database, backups } = workspace(t)
  const backup = await backups(create())
  assert.equal(backup.phase, 'created')
  const offline = (checkout: string) =>
    execFileSync(
      process.execPath,
      ['--experimental-strip-types', 'server/recover.ts', checkout, backup.file.path],
      { encoding: 'utf8', stdio: 'pipe' },
    )
  renameSync(database, database + '.saved')
  assert.throws(() => offline(base), /different checkout/)
  const file = offline(path).split('\n')[1]
  assert.deepEqual(readFileSync(file), readFileSync(backup.file.path))
  renameSync(database + '.saved', database)
})

test('reject corrupt copies, substituted files, path injection and stale workspaces', async (t) => {
  const { path, database, backups } = workspace(t)
  const copy = await backups(create())
  assert.equal(copy.phase, 'created')
  const file = copy.file.path
  const restore = { action: 'recover', id: copy.file.id, requestId: randomUUID() }
  await assert.rejects(backups({ ...restore, id: '../x' }))
  await assert.rejects(backups({ ...create(), path: 'other' }))
  const bytes = readFileSync(file)
  bytes[bytes.length - 1] ^= 1
  writeFileSync(file, bytes)
  await assert.rejects(backups(restore), /missing or changed/)
  assert.deepEqual(readdirSync(database + '.backups'), [copy.file.id])
  renameSync(file, file + '.saved')
  symlinkSync(file + '.saved', file)
  await assert.rejects(backups(restore), /missing or changed/)
  renameSync(path, path + '.saved')
  mkdirSync(path)
  await assert.rejects(backups(create()), /checkout changed/)
  assert.equal(existsSync(join(dirname(dirname(file)), restore.requestId)), false)
})

test('leave space for ongoing saves and refuse unavailable disk statistics', () => {
  for (const available of [NaN, 0, reserveBytes + 4095])
    assert.throws(() => requireCapacity(available, 4096), /Insufficient/)
  assert.doesNotThrow(() => requireCapacity(reserveBytes + 4096, 4096))
})
