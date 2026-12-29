import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { deliveryIndex, inspectDeliveryIndex } from '../server/deliveryIndex.ts'
import { prepareDeliveryPatch } from '../server/repairPatch.ts'
import { repairReview } from '../server/repairChanges.ts'

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Factory',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    },
  )
}
async function fixture(t: TestContext, format = 'sha1') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'delivery-index-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, 'repair')
  const cwd = join(dir, 'staged')
  mkdirSync(source)
  git(source, 'init', '--object-format=' + format, '-b', 'repair', '-q')
  for (const name of ['alpha', 'beta', 'remove', 'unchanged'])
    writeFileSync(join(source, name), 'original\n')
  writeFileSync(join(source, '.gitignore'), 'ignored\n')
  git(source, 'add', '.')
  git(source, 'commit', '-qm', 'base')
  const head = git(source, 'rev-parse', 'HEAD').trim()
  const repair = {
    target: 'a'.repeat(24),
    branch: 'repair',
    topic: {
      branch: 'refs/heads/topic',
      base: 'refs/heads/main',
      head,
      tip: head,
      ancestor: head,
      paths: [],
    },
    replies: [],
  }
  writeFileSync(join(source, 'alpha'), 'approved\n')
  writeFileSync(join(source, 'beta'), 'second\n')
  unlinkSync(join(source, 'remove'))
  writeFileSync(join(source, 'new file'), 'new\n')
  const first = await repairReview(source, repair, () => {}, [])
  const review = await repairReview(
    source,
    repair,
    () => {},
    first.untracked.map((file) => file.id),
  )
  const { patch, expected } = await prepareDeliveryPatch(source, head, review)
  git(source, 'worktree', 'add', '-q', '-b', 'delivery', cwd, head)
  const run = (...args: string[]) => git(cwd, ...args)
  const file = join(dir, 'approved.patch')
  writeFileSync(file, patch)
  run('apply', '--index', file)
  // The source index and working files no longer describe the approved patch.
  writeFileSync(join(source, 'alpha'), 'subsequent edit\n')
  git(source, 'add', 'alpha')
  unlinkSync(join(source, 'new file'))
  const admin = run('rev-parse', '--absolute-git-dir').trim()
  const inspect = (guard: () => void = () => {}) =>
    inspectDeliveryIndex(cwd, 'delivery', head, expected, guard)
  return { dir, cwd, source, head, admin, expected, inspect, run }
}

for (const format of ['sha1', 'sha256']) {
  test(
    format +
      ' expected digest matches literal raw destination records independently of source and config',
    async (t) => {
      const { cwd, dir, admin, head, expected, inspect, run } = await fixture(t, format)
      const raw = () =>
        run(
          '--no-replace-objects',
          'diff-index',
          '--cached',
          '--raw',
          '--no-abbrev',
          '--no-renames',
          '--ignore-submodules=none',
          '-z',
          head,
          '--',
        )
      const records = raw()
      assert.equal(expected, createHash('sha256').update(records).digest('hex'))
      const order = join(dir, 'order')
      writeFileSync(order, 'remove\nbeta\n')
      run('config', 'diff.orderFile', order)
      run('config', 'core.abbrev', '8')
      run('config', 'diff.renames', 'copies')
      assert.equal(run('diff', '--cached', '--name-only').split('\n')[0], 'remove')
      const index = join(admin, 'index')
      const snapshot = () => [
        readFileSync(index),
        statSync(index, { bigint: true }).mtimeNs,
        run('rev-parse', 'HEAD'),
      ]
      const before = snapshot()
      assert.equal(await deliveryIndex(cwd, head), expected)
      assert.equal(await inspect(), 'matches')
      assert.deepEqual(snapshot(), before)
      await assert.rejects(deliveryIndex(cwd, 'HEAD'))
      assert.equal(
        await inspectDeliveryIndex(cwd, 'delivery', head, 'malformed', () => {}),
        'unavailable',
      )
    },
  )
}

test('distinguishes unstaged edits and extra files from index drift at the same paths', async (t) => {
  const { cwd, head, expected, inspect, run } = await fixture(t)
  for (const name of ['ignored', 'untracked']) {
    writeFileSync(join(cwd, name), 'extra\n')
    assert.equal(await inspect(), 'changed', name)
    unlinkSync(join(cwd, name))
  }
  writeFileSync(join(cwd, 'alpha'), 'different bytes\n')
  assert.equal(await deliveryIndex(cwd, head), expected)
  assert.equal(await inspect(), 'changed')
  run('add', 'alpha')
  assert.notEqual(await deliveryIndex(cwd, head), expected)
  assert.equal(await inspect(), 'changed')
})

test('mode-only index changes are detectable with filemode disabled', async (t) => {
  const { cwd, head, expected, inspect, run } = await fixture(t)
  run('config', 'core.fileMode', 'false')
  run('update-index', '--chmod=+x', 'alpha')
  assert.notEqual(await deliveryIndex(cwd, head), expected)
  assert.equal(await inspect(), 'changed')
})

test('locks and hidden flags prevent verification, even with ordinary edits', async (t) => {
  const { admin, cwd, source, run, inspect } = await fixture(t)
  git(source, 'worktree', 'lock', cwd)
  assert.equal(await inspect(), 'unavailable')
  git(source, 'worktree', 'unlock', cwd)
  for (const lock of ['index.lock', 'HEAD.lock']) {
    writeFileSync(join(admin, lock), '')
    assert.equal(await inspect(), 'unavailable')
    unlinkSync(join(admin, lock))
  }
  writeFileSync(join(cwd, 'untracked'), 'extra')
  for (const flag of ['assume-unchanged', 'skip-worktree']) {
    run('update-index', '--' + flag, 'unchanged')
    assert.equal(await inspect(), 'unavailable')
    run('update-index', '--no-' + flag, 'unchanged')
  }
  unlinkSync(join(cwd, 'untracked'))
  assert.equal(await inspect(), 'matches')
})

test('same SHA branch change, detached checkout and moved commit cannot claim the saved index', async (t) => {
  const { run, inspect, head } = await fixture(t)
  run('switch', '-q', '-c', 'other')
  assert.equal(run('rev-parse', 'HEAD').trim(), head)
  assert.equal(await inspect(), 'unavailable')
  run('switch', '-q', '--detach', head)
  assert.equal(await inspect(), 'unavailable')
  run('switch', '-q', 'delivery')
  assert.equal(await inspect(), 'matches')
  run('commit', '-qm', 'delivered')
  assert.equal(await inspect(), 'unavailable')
})

test('identity guard invalidation and branch switches during reads override a matching digest', async (t) => {
  const { inspect, run } = await fixture(t)
  let calls = 0
  assert.equal(
    await inspect(() => {
      if (++calls === 3) throw Error('checkout replaced')
    }),
    'unavailable',
  )
  assert.equal(calls, 3)
  calls = 0
  assert.equal(
    await inspect(() => {
      if (++calls === 3) run('switch', '-q', '-c', 'other')
    }),
    'unavailable',
  )
})

test('a late unstaged edit invalidates the matching cached index', async (t) => {
  const { inspect, cwd } = await fixture(t)
  let calls = 0
  assert.equal(
    await inspect(() => {
      if (++calls === 4) writeFileSync(join(cwd, 'unchanged'), 'late edit\n')
    }),
    'changed',
  )
})

test('replacement commit cannot redefine the base or conceal the staged patch', async (t) => {
  const { inspect, cwd, head, run, expected } = await fixture(t)
  const substitute = run('commit-tree', run('write-tree').trim(), '-m', 'substitute').trim()
  run('replace', head, substitute)
  assert.equal(run('diff', '--cached', '--name-only'), '')
  assert.equal(await deliveryIndex(cwd, head), expected)
  assert.equal(await inspect(), 'matches')
})
