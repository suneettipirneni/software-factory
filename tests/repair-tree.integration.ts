import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { channel } from 'node:diagnostics_channel'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { discoverProjects } from '../server/scopes.ts'
import type { BranchTopic } from '../shared/branchTopic.ts'

const guard = () => {}
const branch = 'fix/review'
async function fixture(t: TestContext) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory repair-')))
  t.after(() => rmSync(temp, { force: true, recursive: true }))
  const cwd = join(temp, 'source')
  const base = join(temp, 'worktrees')
  mkdirSync(cwd)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Factory',
        '-c',
        'user.email=factory@example.invalid',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd,
        stdio: 'pipe',
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      },
    )
      .toString()
      .trim()
  git('init', '-b', 'main')
  const file = join(cwd, 'tracked')
  writeFileSync(file, 'original')
  writeFileSync(join(cwd, '.gitignore'), 'ignored\n')
  git('add', '.')
  git('commit', '-m', 'initial')
  const tip = git('rev-parse', 'HEAD')
  git('switch', '-c', 'topic')
  writeFileSync(file, 'committed')
  git('commit', '-am', 'change')
  const head = git('rev-parse', 'HEAD')
  const topic: BranchTopic = {
    branch: 'refs/heads/topic',
    head,
    base: 'refs/heads/main',
    tip,
    ancestor: tip,
    paths: ['tracked'],
  }
  const projects = await discoverProjects(cwd, '', base)
  return { projects, cwd, base, temp, git, topic, file }
}

test('repair uses the pinned commit, preserves dirty source edits and can verify a durable receipt after restart', async (t) => {
  const { projects, cwd, base, git, topic, temp, file } = await fixture(t)
  writeFileSync(file, 'staged')
  git('add', 'tracked')
  writeFileSync(file, 'dirty')
  writeFileSync(join(cwd, 'untracked'), 'private')
  const index = readFileSync(join(cwd, '.git/index'))
  const marker = join(temp, 'hook-ran')
  writeFileSync(join(cwd, '.git/hooks/post-checkout'), '#!/bin/sh\ntouch "' + marker + '"\n', {
    mode: 0o755,
  })
  git('replace', topic.head, topic.tip)
  const [dest, list] = await Promise.all([
    projects.createRepair('root', branch, topic, guard),
    projects.handle('root', { action: 'list' }),
    assert.rejects(projects.createRepair('root', branch, topic, guard), /already exists/),
  ])
  assert.deepEqual(
    list.choices.find((c) => c.id === dest.id),
    dest,
  )
  assert.notEqual(dest.id, 'root')
  assert.equal(dest.branch, branch)
  assert.equal(dest.head, topic.head)
  assert.equal(readFileSync(join(dest.path, 'tracked'), 'utf8'), 'committed')
  assert.equal(existsSync(join(dest.path, 'untracked')), false)
  assert.equal(existsSync(marker), false)
  assert.equal(readFileSync(file, 'utf8'), 'dirty')
  assert.deepEqual(readFileSync(join(cwd, '.git/index')), index)
  const reopened = await discoverProjects(cwd, '', base)
  assert.deepEqual(await reopened.verifyRepair('root', dest.id, branch, topic, guard), dest)
  await assert.rejects(reopened.verifyRepair('root', 'root', branch, topic, guard))
})

test('stale refs, invalid selected paths, guard failure, invalid names and unsafe configuration do not create a branch', async (t) => {
  const { projects, cwd, git, topic } = await fixture(t)
  const create = (change: Partial<BranchTopic>) =>
    projects.createRepair('root', branch, { ...topic, ...change }, guard)
  for (const change of [
    { tip: topic.head },
    { ancestor: topic.head },
    { paths: ['.gitignore'] },
    { branch: 'HEAD' },
  ])
    await assert.rejects(create(change))
  for (const name of ['..', 'bad..branch', ' white', '--option', 'main'])
    await assert.rejects(projects.createRepair('root', name, topic, guard))
  await assert.rejects(projects.handle('root', { action: 'createRepair', branch, topic }))
  let calls = 0
  await assert.rejects(
    projects.createRepair('root', branch, topic, () => {
      if (++calls === 2) throw Error('posts changed')
    }),
    /posts changed/,
  )
  const nested = await discoverProjects(cwd, '', join(cwd, 'inside'))
  await assert.rejects(nested.createRepair('root', branch, topic, guard), /outside/)
  assert.equal(existsSync(join(cwd, 'inside')), false)
  git('switch', '-c', 'same-head')
  await assert.rejects(create({}), /Refresh/)
  git('switch', 'topic')
  git('config', 'filter.local.smudge', 'false')
  await assert.rejects(create({}), /filters/)
  assert.equal(git('branch', '--list', branch), '')
})

test('retry refuses locks, dirty, untracked, ignored, hidden and staged files and a branch switch at the same SHA', async (t) => {
  const { projects, git, topic } = await fixture(t)
  const dest = await projects.createRepair('root', branch, topic, guard)
  const retry = () => projects.verifyRepair('root', dest.id, branch, topic, guard)
  git('worktree', 'lock', dest.path)
  await assert.rejects(retry(), /locked/)
  git('worktree', 'unlock', dest.path)
  for (const name of ['ignored', 'untracked']) {
    const path = join(dest.path, name)
    writeFileSync(path, 'local')
    await assert.rejects(retry(), /clean/)
    rmSync(path)
  }
  const at = (...args: string[]) => git('-C', dest.path, ...args)
  const lock = join(at('rev-parse', '--absolute-git-dir'), 'index.lock')
  writeFileSync(lock, '')
  await assert.rejects(retry(), /locked/)
  rmSync(lock)
  at('update-index', '--assume-unchanged', 'tracked')
  writeFileSync(join(dest.path, 'tracked'), 'other')
  await assert.rejects(retry(), /clean/)
  at('update-index', '--no-assume-unchanged', 'tracked')
  await assert.rejects(retry(), /clean/)
  at('add', 'tracked')
  await assert.rejects(retry(), /clean/)
  at('restore', '--source=HEAD', '--staged', '--worktree', 'tracked')
  at('switch', '-c', 'same')
  await assert.rejects(retry(), /changed/)
  at('switch', branch)
  assert.deepEqual(await retry(), dest)
  git('switch', '-c', 'elsewhere')
  await assert.rejects(retry(), /Refresh/)
})

test('recreated checkout at the exact same path and commit cannot reuse an old receipt', async (t) => {
  const { projects, git, topic } = await fixture(t)
  const dest = await projects.createRepair('root', branch, topic, guard)
  git('worktree', 'remove', dest.path)
  git('worktree', 'add', dest.path, branch)
  await assert.rejects(projects.verifyRepair('root', dest.id, branch, topic, guard), /unavailable/)
})

test('source switch during Git add leaves the worktree for inspection and invalidates creation', async (t) => {
  const { projects, cwd, git, topic } = await fixture(t)
  git('branch', 'switched')
  const spawning = channel('tracing:child_process.spawn:start')
  const change = (message: unknown) => {
    const { options } = message as { options: { args: string[]; cwd: string } }
    if (options.cwd === cwd && options.args.includes('worktree') && options.args.includes('add'))
      git('symbolic-ref', 'HEAD', 'refs/heads/switched')
  }
  spawning.subscribe(change)
  try {
    await assert.rejects(projects.createRepair('root', branch, topic, guard), /worktree may remain/)
  } finally {
    spawning.unsubscribe(change)
  }
  const list = await projects.handle('root', { action: 'list' })
  assert.ok(list.choices.some((row) => row.branch === branch && row.head === topic.head))
})

test('a rejected final guard retains the new checkout and resets the queue for discovery', async (t) => {
  const { projects, git, topic } = await fixture(t)
  await assert.rejects(
    projects.createRepair('root', branch, topic, () => {
      if (git('branch', '--list', branch)) throw Error('changed post')
    }),
    /worktree may remain/,
  )
  const list = await projects.handle('root', { action: 'list' })
  const target = list.choices.find((c) => c.branch === branch)
  assert.ok(target)
  let calls = 0
  await assert.rejects(
    projects.verifyRepair('root', target.id, branch, topic, () => {
      if (++calls === 2) throw Error('late change')
    }),
    /late change/,
  )
  assert.equal(readFileSync(join(target.path, 'tracked'), 'utf8'), 'committed')
})

test('a detached linked source binds the repair path independently of the primary checkout', async (t) => {
  const { projects, temp, git, topic } = await fixture(t)
  const linked = join(temp, 'linked')
  git('worktree', 'add', '--detach', linked, topic.head)
  const list = await projects.handle('root', { action: 'list' })
  const source = list.choices.find((row) => row.path === linked)!
  const detached = { ...topic, branch: 'HEAD' }
  const target = await projects.createRepair(source.id, branch, detached, guard)
  assert.equal(
    (await projects.verifyRepair(source.id, target.id, branch, detached, guard)).id,
    target.id,
  )
  await assert.rejects(
    projects.verifyRepair('root', target.id, branch, topic, guard),
    /unavailable/,
  )
  git('branch', '-f', 'main', topic.head)
  await assert.rejects(
    projects.verifyRepair(source.id, target.id, branch, detached, guard),
    /Refresh/,
  )
})
