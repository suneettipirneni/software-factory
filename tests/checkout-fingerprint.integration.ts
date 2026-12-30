import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { checkoutFingerprint } from '../server/codex/checkoutFingerprint.ts'
import { workspaceRuntime } from '../server/runtime.ts'
import { identity } from '../server/scopes.ts'
import { automaticReview, freezeTeam } from '../shared/pipelines.ts'
import { automaticEvidence } from '../shared/automaticReview.ts'

function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-output-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cwd = join(dir, 'shop')
  mkdirSync(cwd)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd,
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        stdio: 'pipe',
      },
    )
  git('init', '-qb', 'main')
  const edit = (name: string, text: string) => writeFileSync(join(cwd, name), text)
  edit('cart.ts', 'first')
  edit('.gitignore', 'cache\n')
  git('add', '.')
  git('commit', '-qm', 'test')
  return { dir, cwd, git, edit, read: () => checkoutFingerprint(cwd, () => {}) }
}

test('Git observation binds same-size edits, untracked names, index and branch without touching the index', async (t) => {
  const { cwd, git, edit, read } = fixture(t)
  const clean = await read()
  edit('cache', 'ignored')
  assert.equal(await read(), clean)
  edit('cart.ts', 'other')
  const dirty = await read()
  assert.notEqual(dirty, clean)
  edit('cart.ts', 'third')
  assert.notEqual(await read(), dirty)
  edit('new file', 'abc')
  const untracked = await read()
  edit('new file', 'def')
  assert.notEqual(await read(), untracked)
  git('add', '.')
  const staged = await read()
  const index = readFileSync(join(cwd, '.git/index'))
  assert.equal(await read(), staged)
  assert.deepEqual(readFileSync(join(cwd, '.git/index')), index)
  git('switch', '-qc', 'other')
  assert.notEqual(await read(), staged)
  git('update-index', '--assume-unchanged', 'cart.ts')
  await assert.rejects(read())
})

test('a late edit, checkout replacement, linked path or filter cannot yield a stable observation', async (t) => {
  const { cwd, git, edit, read } = fixture(t)
  let checks = 0
  await assert.rejects(
    checkoutFingerprint(cwd, () => {
      if (++checks === 2) edit('cart.ts', 'late')
    }),
  )
  await assert.rejects(
    checkoutFingerprint(cwd, () => {
      throw Error('unavailable')
    }),
  )
  symlinkSync('cart.ts', join(cwd, 'linked'))
  await assert.rejects(read())
  rmSync(join(cwd, 'linked'))
  git('config', 'filter.example.clean', 'false')
  await assert.rejects(read())
})

for (const drift of [false, true])
  test(
    'automation with no file events ' +
      (drift ? 'holds a late shell edit' : 'accepts stable shell output'),
    async (t) => {
      const { dir, cwd, edit } = fixture(t)
      const before = process.env.FACTORY_DB
      process.env.FACTORY_DB = join(dir, 'journal.sqlite')
      t.after(() => {
        if (before === undefined) delete process.env.FACTORY_DB
        else process.env.FACTORY_DB = before
      })
      const runtime = workspaceRuntime(
        'root',
        { path: cwd, key: identity(cwd)! },
        resolve('tests/fixtures/codex'),
        resolve('tests'),
        () => [],
      )
      t.after(() => runtime.close())
      const { loops } = runtime
      edit('cart.ts', 'other')
      const [goal] = loops.handle({
        action: 'start',
        input: {
          title: 'Enforce criterion retries',
          repo: 'shop',
          instructions: 'Check cart pricing',
          checks: ['Price is correct', 'Empty cart works'],
          budget: 2,
          write: true,
          reviewBuilders: false,
          factoryFlow: 'automatic-v1',
          pipeline: freezeTeam(automaticReview, []),
        },
      })
      let observed = false
      for (let n = 0; n < 800 && goal.status === 'running'; n++) {
        const last = goal.steps.at(-1)
        if (!observed && last?.role === 'Tester' && last.cycle === 2) {
          assert.ok(goal.outputGuard?.phase === 'watching' && goal.outputGuard.checkout)
          observed = true
          if (drift) edit('cart.ts', 'third')
        }
        await delay(25)
      }
      assert.ok(observed, goal.note)
      assert.equal(goal.status, 'review', goal.note)
      assert.deepEqual(
        goal.steps.flatMap((s) => s.files),
        [],
      )
      assert.equal(!!automaticEvidence(goal), !drift)
      assert.equal(goal.outputGuard?.phase, drift ? 'held' : 'verified')
      if (drift) assert.match(goal.note, /Git checkout changed/)
      assert.deepEqual(runtime.storage.goals()[0].outputGuard, goal.outputGuard)
    },
  )
