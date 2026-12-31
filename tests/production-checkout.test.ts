import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  realpathSync,
  renameSync,
  readFileSync,
  symlinkSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { gitPath } from '../server/gitRuntime.ts'
import { inspectCheckout, currentCommit } from '../server/production/checkout.ts'
import { firstCommit } from '../server/production/initialize.ts'
import { discoverProjects, identity } from '../server/scopes.ts'
import { learning, remember, moveProjectKnowledge } from '../server/production/learning.ts'

function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-first-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'Booking App')
  mkdirSync(cwd)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@localhost',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim()
  return { root, cwd, git }
}
const check = () => {}
async function preview(cwd: string) {
  const result = await firstCommit(cwd, check)
  assert.equal(result.phase, 'preview')
  return result
}

test('Finder Git fallback ignores relative directories and keeps explicit installations first', () => {
  const paths = gitPath(
    ['.', '', 'bin', '/custom/bin', '/usr/bin', '/bin'].join(delimiter),
    'darwin',
  ).split(delimiter)
  assert.equal(paths[0], '/custom/bin')
  assert.ok(paths.indexOf('/opt/homebrew/bin') < paths.indexOf('/usr/bin'))
  assert.ok(paths.includes('/usr/local/bin'))
  assert.ok(!paths.some((dir) => !dir.startsWith('/')))
  assert.ok(gitPath('/missing/bin', 'darwin').split(delimiter).includes('/usr/bin'))
})

test('preview leaves no metadata, honors exclusions, and installs only the reviewed local tree', async (t) => {
  const { cwd, root, git } = fixture(t)
  mkdirSync(join(cwd, 'node_modules'))
  for (const file of [
    'app.ts',
    'a name.ts',
    '[brackets].ts',
    'node_modules/dep',
    'api-key.json',
    '.env.local',
    'local.sqlite',
    'ignored',
    'local.db-wal',
  ]) {
    writeFileSync(join(cwd, file), 'sample')
  }
  symlinkSync(join(root, 'outside'), join(cwd, 'link'))
  writeFileSync(join(cwd, '.gitignore'), 'ignored\n')
  const state = await preview(cwd)
  assert.equal(existsSync(join(cwd, '.git')), false)
  assert.deepEqual(state.files, ['.gitignore', '[brackets].ts', 'a name.ts', 'app.ts'])
  const result = await firstCommit(cwd, check, { tree: state.tree, installed: check })
  assert.equal(result.phase, 'ready')
  assert.equal(currentCommit(cwd), result.commit)
  assert.equal(git('rev-parse', 'HEAD^{tree}'), state.tree)
  assert.equal(git('remote'), '')
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(readFileSync(join(cwd, '.env.local'), 'utf8'), 'sample')
  await assert.rejects(preview(cwd), /folder changed/)
})

test('review cannot commit changed files or override a repository that appeared later', async (t) => {
  const { cwd, git } = fixture(t)
  const file = join(cwd, 'index.ts')
  writeFileSync(file, 'one')
  const { tree } = await preview(cwd)
  writeFileSync(file, 'two')
  await assert.rejects(firstCommit(cwd, check, { tree, installed: check }), /folder changed/)
  assert.equal(existsSync(join(cwd, '.git')), false)
  git('init', '-qb', 'trunk')
  git('add', 'index.ts')
  assert.equal(inspectCheckout(cwd).phase, 'blocked')
  await assert.rejects(firstCommit(cwd, check, { tree, installed: check }), /folder changed/)
  assert.equal(git('show', ':index.ts'), 'two')
  assert.equal(git('branch', '--show-current'), 'trunk')
})

test('empty folders can start, project memory follows first Git identity and later replacements are rejected', async (t) => {
  const { cwd, root, git } = fixture(t)
  const scopes = await discoverProjects(cwd, '')
  const previous = identity(cwd)!
  remember(cwd, 'In this project, I prefer compact tables')
  const before = learning(cwd).preferences
  assert.equal(before.length, 1)
  const { tree, files } = await preview(cwd)
  assert.deepEqual(files, [])
  const adopt = scopes.prepareRepository('root')
  await firstCommit(cwd, check, {
    tree,
    installed: () => moveProjectKnowledge(cwd, previous, adopt()),
  })
  assert.equal((await scopes.checkout('root')).key, identity(cwd))
  assert.deepEqual(learning(cwd).preferences, before)
  assert.equal(git('rev-list', '--count', 'HEAD'), '1')
  renameSync(join(cwd, '.git'), join(root, 'previous'))
  git('init', '-q')
  await assert.rejects(scopes.checkout('root'), /unavailable/)
  assert.deepEqual(learning(cwd).preferences, [])
})

test('linked checkouts are ready, subfolders and invalid Git metadata are never initialized', async (t) => {
  const { cwd, git, root } = fixture(t)
  git('init', '-q')
  git('commit', '--allow-empty', '-qm', 'base')
  const child = join(cwd, 'child')
  mkdirSync(child)
  assert.equal(inspectCheckout(child).phase, 'blocked')
  assert.throws(() => currentCommit(child), /repository root/)
  const linked = join(root, 'linked')
  git('worktree', 'add', '-q', '-b', 'feature', linked)
  assert.equal(currentCommit(linked), currentCommit(cwd))
  writeFileSync(join(child, '.git'), 'broken')
  assert.equal(inspectCheckout(child).phase, 'blocked')
  await assert.rejects(preview(child), /folder changed/)
})
