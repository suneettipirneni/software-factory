import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { channel } from 'node:diagnostics_channel'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { repairChanges, repairReview } from '../server/repairChanges.ts'

function fixture(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'repair changes-')))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Factory',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd,
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
        stdio: 'pipe',
      },
    )
      .toString()
      .trim()
  const write = (name: string, body: string) => writeFileSync(join(cwd, name), body)
  git('init', '-b', 'repair/local')
  write('tracked', 'original\n')
  write('removed', 'gone\n')
  write('.gitignore', 'ignored\n')
  write('.gitattributes', 'tracked diff=custom\n')
  git('add', '.')
  git('commit', '-m', 'initial')
  const head = git('rev-parse', 'HEAD')
  const repair = {
    branch: 'repair/local',
    target: 'a'.repeat(24),
    topic: {
      branch: 'refs/heads/topic',
      head,
      base: 'refs/heads/main',
      ancestor: head,
      tip: head,
      paths: [],
    },
    replies: [],
  }
  return {
    cwd,
    git,
    write,
    repair,
    review: (selected: string[] = [], guard = () => {}) =>
      repairReview(cwd, repair, guard, selected),
    read: (guard = () => {}) => repairChanges(cwd, repair, guard),
  }
}

test('live delta compares final tracked content to HEAD without staging or reading untracked files', async (t) => {
  const { cwd, git, write, read } = fixture(t)
  write('ignored', 'secret')
  write('untracked', 'secret')
  assert.deepEqual(await read(), { files: [], omitted: 0 })
  write('tracked', 'staged\n')
  write('new name', 'new\n')
  git('add', 'tracked', 'new name')
  write('tracked', 'final\n')
  rmSync(join(cwd, 'removed'))
  const result = await read()
  assert.equal(result.omitted, 0)
  assert.deepEqual(
    result.files.map((f) => f.path),
    ['new name', 'removed', 'tracked'],
  )
  assert.match(result.files[0].patch, /new file mode/)
  assert.match(result.files[1].patch, /deleted file mode/)
  assert.match(result.files[2].patch, /-original\n\+final/)
  assert.doesNotMatch(JSON.stringify(result), /secret|staged/)
  assert.equal(git('show', ':tracked'), 'staged')
  git('rm', '--cached', 'removed')
  write('removed', 'untracked secret')
  assert.doesNotMatch(JSON.stringify(await read()), /secret/)
})

test('binary, link, unsafe name and oversized changes are counted without partial patches', async (t) => {
  const { cwd, git, write, read } = fixture(t)
  write('binary', 'a\0b')
  write('huge', 'z'.repeat(530000))
  write('odd\nname', 'hidden')
  symlinkSync('untracked', join(cwd, 'link'))
  git('add', '.')
  write('untracked', 'private')
  write('tracked', 'visible')
  const result = await read()
  assert.equal(result.omitted, 4)
  assert.deepEqual(
    result.files.map((f) => f.path),
    ['tracked'],
  )
  assert.doesNotMatch(JSON.stringify(result), /private|hidden/)
})

test('file and serialized response limits count excluded changes', async (t) => {
  const { git, write, read } = fixture(t)
  for (let i = 0; i < 43; i++) write('file' + i, 'short')
  git('add', '.')
  const result = await read()
  assert.equal(result.files.length, 40)
  assert.equal(result.omitted, 3)
  write('file0', 'x'.repeat(300000))
  write('file1', 'y'.repeat(300000))
  const large = await read()
  assert.ok(Buffer.byteLength(JSON.stringify(large)) <= 512 * 1024)
  assert.equal(large.files.length, 39)
  assert.equal(large.omitted, 4)
})

test('custom drivers never run and clean filters fail closed', async (t) => {
  const { cwd, git, write, read } = fixture(t)
  write('tracked', 'changed')
  git('config', 'diff.external', 'touch executed')
  git('config', 'diff.custom.textconv', 'touch executed')
  git('config', 'diff.custom.command', 'touch executed')
  assert.match((await read()).files[0].patch, /\+changed/)
  git('config', 'filter.test.clean', 'touch executed')
  write('.gitattributes', 'tracked filter=test')
  await assert.rejects(read(), /filters/)
  assert.equal(existsSync(join(cwd, 'executed')), false)
})

test('wrong branch, detached HEAD, hidden edits and newer commit cannot be reviewed', async (t) => {
  const { git, read, write } = fixture(t)
  git('switch', '-c', 'other')
  await assert.rejects(read(), /branch/)
  git('switch', '--detach')
  await assert.rejects(read())
  git('switch', 'repair/local')
  git('update-index', '--assume-unchanged', 'tracked')
  write('tracked', 'hidden')
  await assert.rejects(read(), /hidden/)
  git('update-index', '--no-assume-unchanged', 'tracked')
  git('commit', '-am', 'moved')
  await assert.rejects(read(), /HEAD/)
})

test('same-length edits during preview and lost checkout guards reject the snapshot', async (t) => {
  const { cwd, read, write } = fixture(t)
  write('tracked', 'first')
  const spawning = channel('tracing:child_process.spawn:start')
  const change = (message: unknown) => {
    const { options } = message as { options: { args: string[]; cwd: string } }
    if (options.cwd === cwd && options.args.includes('--patch')) write('tracked', 'later')
  }
  spawning.subscribe(change)
  try {
    await assert.rejects(read(), /changed during review/)
  } finally {
    spawning.unsubscribe(change)
  }
  assert.match((await read()).files[0].patch, /\+later/)
  let calls = 0
  await assert.rejects(
    read(() => {
      if (++calls > 1) throw Error('lost checkout')
    }),
    /lost checkout/,
  )
})

test('linked repair worktree keeps the source isolated and skips symlinked parents', async (t) => {
  const { cwd, git, write } = fixture(t)
  mkdirSync(join(cwd, 'nested'))
  write('nested/example', 'base')
  git('add', 'nested')
  git('commit', '-m', 'nested')
  const head = git('rev-parse', 'HEAD')
  const linked = join(cwd, 'linked')
  git('worktree', 'add', '-b', 'repair/linked', linked)
  write('nested/example', 'source secret')
  write('linked/tracked', 'visible')
  rmSync(join(linked, 'nested'), { recursive: true })
  symlinkSync(join(cwd, 'nested'), join(linked, 'nested'))
  const result = await repairChanges(
    linked,
    {
      branch: 'repair/linked',
      target: 'a'.repeat(24),
      topic: {
        branch: 'refs/heads/topic',
        head,
        base: 'refs/heads/main',
        ancestor: head,
        tip: head,
        paths: [],
      },
      replies: [],
    },
    () => {},
  )
  assert.equal(result.omitted, 1)
  assert.deepEqual(
    result.files.map((f) => f.path),
    ['tracked'],
  )
  assert.doesNotMatch(JSON.stringify(result), /secret/)
})

test('names only until opt-in, deterministic scoped IDs, separate tracked and new patches', async (t) => {
  const { cwd, write, repair, review, read } = fixture(t)
  write('tracked', 'edited')
  write('fresh file.ts', 'new content')
  write('other.ts', 'never selected')
  const initial = await review()
  assert.match(initial.revision, /^[a-f0-9]{64}$/)
  assert.deepEqual(
    initial.untracked.map((f) => f.path),
    ['fresh file.ts', 'other.ts'],
  )
  assert.deepEqual(initial.additions, [])
  assert.doesNotMatch(JSON.stringify(initial), /new content|never selected/)
  assert.deepEqual(await read(), { files: initial.files, omitted: initial.omitted })
  const { id } = initial.untracked[0]
  assert.match(id, /^[a-f0-9]{64}$/)
  const chosen = await review([id])
  assert.deepEqual(chosen.untracked, initial.untracked)
  assert.equal(chosen.additions.length, 1)
  assert.match(chosen.additions[0].patch, /\+new content/)
  assert.doesNotMatch(JSON.stringify(chosen), /never selected/)
  assert.notEqual(chosen.revision, initial.revision)
  assert.deepEqual(await review([id]), chosen)
  await assert.rejects(
    repairReview(cwd, { ...repair, target: 'b'.repeat(24) }, () => {}, [id]),
    /selection/,
  )
  await assert.rejects(review([id, id]), /selection/)
  await assert.rejects(review(['../tracked']), /ID/)
  write('fresh file.ts', 'new version')
  const edited = await review([id])
  assert.notEqual(edited.revision, chosen.revision)
  assert.match(edited.additions[0].patch, /new version/)
  write('tracked', 'second edit')
  assert.notEqual((await review([id])).revision, edited.revision)
})

test('never expose denied names, invalid byte paths, overlaps, nested repositories or links', async (t) => {
  const { cwd, git, write, review } = fixture(t)
  write('ignored', 'never')
  const clean = await review()
  assert.equal(clean.hidden, 0)
  for (const name of [
    '.env',
    'credentials.json',
    'id_rsa',
    'client.pem',
    'bad\nname',
    'something\u202etxt',
  ])
    write(name, 'private')
  // macOS rejects non-UTF-8 names. Exercise the lossy decoding collision
  // there and use the raw directory entry on filesystems that support it.
  const invalid = Buffer.concat([Buffer.from(cwd + '/invalid'), Buffer.from([255])])
  writeFileSync(process.platform === 'darwin' ? invalid.toString() : invalid, 'private')
  write('huge', 'x'.repeat(192 * 1024 + 1))
  write('hard', 'private')
  linkSync(join(cwd, 'hard'), join(cwd, 'duplicate'))
  symlinkSync('ignored', join(cwd, 'link'))
  mkdirSync(join(cwd, 'inside'))
  git('init', 'inside')
  write('inside/file', 'private')
  git('rm', '--cached', 'removed')
  const hidden = await review()
  assert.deepEqual(hidden.untracked, [])
  assert.ok(hidden.hidden >= 12)
  assert.doesNotMatch(JSON.stringify(hidden), /credentials|private|inside|invalid|ignored|\.env/)
  write('.secret', 'private')
  assert.notEqual((await review()).revision, hidden.revision)
  write('binary', 'x\0y')
  const binary = await review()
  assert.deepEqual(
    binary.untracked.map((f) => f.path),
    ['binary'],
  )
  await assert.rejects(review([binary.untracked[0].id]), /UTF-8/)
  writeFileSync(join(cwd, 'binary'), Buffer.from([0xff]))
  await assert.rejects(review([binary.untracked[0].id]), /UTF-8/)
})

test('removed, ignored, replaced, staged and concurrently changed selections fail closed', async (t) => {
  const { cwd, write, git, review } = fixture(t)
  mkdirSync(join(cwd, 'src'))
  write('src/new', 'change')
  const first = await review()
  const ids = first.untracked.map((f) => f.id)
  write('.gitignore', 'src/\n')
  await assert.rejects(review(ids), /selection/)
  write('.gitignore', 'ignored\n')
  git('add', 'src/new')
  await assert.rejects(review(ids), /selection/)
  git('rm', '--cached', 'src/new')
  rmSync(join(cwd, 'src'), { recursive: true })
  await assert.rejects(review(ids), /selection/)
  symlinkSync('.', join(cwd, 'src'))
  await assert.rejects(review(ids), /selection/)
  rmSync(join(cwd, 'src'))
  mkdirSync(join(cwd, 'src'))
  write('src/new', 'change')
  for (const mutate of [
    () => write('src/new', 'edited'),
    () => write('added', 'new'),
    () => rmSync(join(cwd, 'src/new')),
  ]) {
    const spawning = channel('tracing:child_process.spawn:start')
    let changed = false
    const onSpawn = (message: unknown) => {
      const { options } = message as { options: { args: string[]; cwd: string } }
      if (!changed && options.cwd === cwd && options.args.includes('--patch')) {
        changed = true
        mutate()
      }
    }
    write('tracked', 'trigger')
    spawning.subscribe(onSpawn)
    try {
      await assert.rejects(review(ids), /changed during review/)
    } finally {
      spawning.unsubscribe(onSpawn)
    }
    assert.ok(changed)
  }
})

test('caps file names, selections and serialized additions independently', async (t) => {
  const { write, review, cwd } = fixture(t)
  for (let i = 0; i < 102; i++) write('safe' + i, 'body')
  const initial = await review()
  assert.equal(initial.untracked.length, 100)
  assert.equal(initial.hidden, 2)
  const ids = initial.untracked.slice(0, 11).map((f) => f.id)
  await assert.rejects(review(ids), /10/)
  const ten = await review(ids.slice(0, 10))
  assert.equal(ten.additions.length, 10)
  rmSync(join(cwd, 'safe99'))
  const removed = await review()
  assert.equal(removed.hidden, 1)
  assert.notEqual(removed.revision, initial.revision)
  for (const f of initial.untracked.slice(0, 3)) write(f.path, 'z'.repeat(180 * 1024))
  await assert.rejects(review(ids.slice(0, 3)), /512 KiB/)
})

test('a large denied inventory counts the tail and invalidates stale selections beyond the inspection budget', async (t) => {
  const { write, review } = fixture(t)
  write('z-last', 'file')
  const first = await review()
  for (let n = 0; n < 520; n++) write('.hidden' + n, '')
  const limited = await review()
  assert.deepEqual(limited.untracked, [])
  assert.equal(limited.hidden, 521)
  await assert.rejects(review([first.untracked[0].id]), /selection/)
  write('z-more', 'another')
  const changed = await review()
  assert.equal(changed.hidden, 522)
  assert.notEqual(changed.revision, limited.revision)
})

test('listing and mixed stale selections never open file contents', async (t) => {
  const { cwd, write, review } = fixture(t)
  write('a', 'private')
  write('b', 'selected')
  const open = t.mock.method(fs, 'open')
  syncBuiltinESMExports()
  try {
    const listing = await review()
    const id = listing.untracked[1].id
    await assert.rejects(review([id, '0'.repeat(64)]), /selection/)
    assert.equal(open.mock.callCount(), 0)
    await review([id])
    assert.deepEqual(
      open.mock.calls.map((c) => c.arguments[0]),
      [join(cwd, 'b')],
    )
  } finally {
    open.mock.restore()
    syncBuiltinESMExports()
  }
})

test('staged gitlink additions, moves and removals require acknowledgement without a checkout', async (t) => {
  const { git, review, repair, cwd } = fixture(t)
  const stage = (oid: string) =>
    git('update-index', '--add', '--cacheinfo', '160000,' + oid + ',vendor')
  const first = repair.topic.head
  stage(first)
  git('config', 'submodule.vendor.ignore', 'all')
  const added = await review()
  assert.deepEqual(added.files, [])
  assert.equal(added.omitted, 1)
  git('commit', '-m', 'pin vendor')
  repair.topic.head = git('rev-parse', 'HEAD')
  assert.equal((await review()).omitted, 0)
  stage(repair.topic.head)
  const updated = await review()
  assert.equal(updated.omitted, 1)
  assert.deepEqual(updated.files, [])
  git('update-index', '--force-remove', 'vendor')
  const deleted = await review()
  assert.equal(deleted.omitted, 1)
  assert.notEqual(deleted.revision, updated.revision)
  assert.equal(existsSync(join(cwd, 'vendor')), false)
})

test('same-size unstaged binary edits invalidate exclusions without changing selected IDs', async (t) => {
  const { cwd, git, write, repair, review } = fixture(t)
  const binary = (value: number) => writeFileSync(join(cwd, 'asset'), Buffer.from([0, value]))
  binary(1)
  git('add', 'asset')
  git('commit', '-m', 'binary')
  repair.topic.head = git('rev-parse', 'HEAD')
  binary(2)
  write('extra', 'selected')
  const selected = (await review()).untracked.map((f) => f.id)
  const prior = await review(selected)
  assert.equal(prior.omitted, 1)
  assert.deepEqual(prior.files, [])
  assert.equal((await review(selected)).revision, prior.revision)
  binary(3)
  const changed = await review(selected)
  assert.notEqual(changed.revision, prior.revision)
  assert.deepEqual(changed.additions, prior.additions)
  assert.equal(changed.omitted, 1)
})

test('gitlink type changes count once and cannot expose a replaced file', async (t) => {
  const { git, repair, review } = fixture(t)
  git('update-index', '--add', '--cacheinfo', '160000,' + repair.topic.head + ',tracked')
  const result = await review()
  assert.equal(result.omitted, 1)
  assert.deepEqual(result.files, [])
  assert.deepEqual(result.untracked, [])
})

test('edits beyond the tracked patch cap invalidate the previous revision', async (t) => {
  const { write, git, review } = fixture(t)
  for (let i = 0; i < 41; i++) write('path-' + String(i).padStart(2, '0'), 'initial')
  git('add', '.')
  const prior = await review()
  assert.equal(prior.files.length, 40)
  assert.equal(prior.omitted, 1)
  write('path-40', 'changed')
  const next = await review()
  assert.deepEqual(next.files, prior.files)
  assert.notEqual(next.revision, prior.revision)
})
