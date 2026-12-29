import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { discoverProjects } from '../server/scopes.ts'
import { startFactory } from '../server/service.ts'

test('worktrees isolate code, storage and Codex jobs without disturbing local changes', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-scopes-')))
  const repo = join(dir, 'original')
  mkdirSync(repo)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Factory',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd: repo,
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      },
    )
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  git('init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'file.ts'), 'first')
  git('add', 'file.ts')
  git('commit', '-qm', 'fixture')
  writeFileSync(join(repo, 'file.ts'), 'unfinished')
  const projects = await discoverProjects(repo, '', join(dir, 'trees'))
  const {
    choices: [main],
  } = await projects.handle('root', { action: 'list' })
  assert.equal(main.branch, 'main')
  for (const branch of ['--x', '../escape', 'HEAD', 'bad//branch'])
    await assert.rejects(projects.handle('root', { action: 'create', head: main.head, branch }))
  await assert.rejects(
    projects.handle('root', { action: 'create', head: 'f'.repeat(40), branch: 'stale' }),
  )
  const { choices, selected } = await projects.handle('root', {
    action: 'create',
    branch: 'feature/preview',
    head: main.head,
  })
  const tree = choices.find((c) => c.id === selected)!
  assert.equal(tree.branch, 'feature/preview')
  assert.equal(readFileSync(join(tree.path, 'file.ts'), 'utf8'), 'first')
  assert.equal(readFileSync(join(repo, 'file.ts'), 'utf8'), 'unfinished')
  assert.equal(git('branch', '--show-current').toString().trim(), 'main')
  const old = process.env.FACTORY_DB
  process.env.FACTORY_DB = ':memory:'
  const server = await startFactory(repo, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  t.after(() => {
    server.close()
    if (old) process.env.FACTORY_DB = old
    else delete process.env.FACTORY_DB
  })
  const post = (scope: string, url: string, data = {}) =>
    fetch(server.url + '/api/' + url, {
      method: 'POST',
      headers: {
        Origin: server.url,
        'X-Factory': '1',
        'X-Factory-Workspace': scope,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    })
  const json = async (scope: string, url: string, data = {}) => {
    const res = await post(scope, url, data)
    assert.ok(res.ok, await res.clone().text())
    return res.json()
  }
  assert.equal((await json(selected, 'info')).cwd, tree.path)
  assert.equal((await json('root', 'info')).cwd, repo)
  assert.equal((await post('unknown', 'state')).status, 400)
  await json(selected, 'state', { key: 'projects', value: ['test'] })
  assert.deepEqual((await json(selected, 'state')).projects, ['test'])
  assert.equal((await json('root', 'state')).projects, undefined)
  const run = await json(selected, 'start', {
    prompt: 'Hold this run',
    access: 'read-only',
    effort: 'medium',
  })
  const steer = { ...run, requestId: crypto.randomUUID(), text: 'Check the active worktree.' }
  assert.equal((await post('root', 'steer', steer)).status, 400)
  assert.equal((await post('root', 'stop', run)).status, 400)
  assert.equal((await post(selected, 'stop', run)).status, 200)
  assert.equal((await post(selected, 'steer', steer)).status, 400)
})
