import { workingTree } from '../server/workingTree.ts'
import { prepareTransfer, stageTransfer } from '../server/transfer.ts'
import type { TreeFile } from '../shared/tree.ts'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  existsSync,
  symlinkSync,
  renameSync,
  rmSync,
  realpathSync,
  mkdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { discoverProjects } from '../server/scopes.ts'

function repo(t: TestContext) {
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
        stdio: 'pipe',
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      },
    )
      .toString()
      .trim()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  git('init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'file.ts'), 'first')
  git('add', 'file.ts')
  git('commit', '-qm', 'fixture')
  return {
    cwd: repo,
    base: join(dir, 'new checkouts'),
    git,
    head: git('rev-parse', 'HEAD'),
    temp: dir,
  }
}

test('linked and detached checkouts can create independent branches without running checkout hooks', async (t) => {
  const { cwd, git, base, head, temp } = repo(t)
  const detached = join(temp, 'detached workspace')
  git('worktree', 'add', '--detach', detached, head)
  git('worktree', 'lock', '--reason', 'manual lock', detached)
  const hook = join(cwd, '.git', 'hooks', 'post-checkout')
  writeFileSync(hook, '#!/bin/sh\ntouch "' + join(temp, 'unexpected') + '"\n', { mode: 0o755 })
  const projects = await discoverProjects(detached, '', base)
  const list = await projects.handle('root', { action: 'list' })
  assert.equal(list.choices.find((c) => c.root)?.branch, 'Detached HEAD')
  assert.equal(list.choices.find((c) => c.root)?.locked, true)
  const created = await projects.handle('root', { action: 'create', branch: 'release/v1.2', head })
  assert.equal(created.choices.length, 3)
  assert.equal(created.choices.find((c) => c.id === created.selected)?.branch, 'release/v1.2')
  assert.equal(existsSync(join(temp, 'unexpected')), false)
  git('worktree', 'remove', await projects.lookup(created.selected))
  await projects.handle('root', { action: 'list' })
  await assert.rejects(projects.lookup(created.selected), /unavailable/)
})

test('branch collisions and custom checkout filters fail before Git writes files', async (t) => {
  const { cwd, git, base, head } = repo(t)
  const projects = await discoverProjects(cwd, '', base)
  git('branch', 'taken')
  await assert.rejects(
    projects.handle('root', { action: 'create', branch: 'taken', head }),
    /already exists/,
  )
  git('config', 'filter.local.smudge', 'cat')
  await assert.rejects(
    projects.handle('root', { action: 'create', branch: 'untouched', head }),
    /custom checkout filters/,
  )
  assert.equal(git('branch', '--list', 'untouched'), '')
  assert.equal(existsSync(base), false)
})

test('overlapping requests publish only verified worktrees and recover after duplicate creation', async (t) => {
  const { cwd, base, head, git } = repo(t)
  const scopes = await discoverProjects(cwd, '', base)
  const input = { action: 'create', branch: 'parallel', head }
  const [created, listed, , recovered] = await Promise.all([
    scopes.handle('root', input),
    scopes.handle('root', { action: 'list' }),
    assert.rejects(scopes.handle('root', input), /already exists/),
    scopes.handle('root', { action: 'create', branch: 'next', head }),
  ])
  assert.deepEqual(listed.choices, created.choices)
  assert.equal(recovered.choices.length, 3)
  const first = recovered.choices.find((choice) => choice.id === created.selected)!
  assert.equal(first.branch, 'parallel')
  assert.equal(first.head, head)
  assert.equal((await scopes.checkout(first.id)).path, first.path)
  assert.equal(
    git('-C', await scopes.lookup(recovered.selected), 'branch', '--show-current'),
    'next',
  )
})

test('a failed Git add requires fresh discovery before retrying the same request', async (t) => {
  const { cwd, base, head, git } = repo(t)
  const scopes = await discoverProjects(cwd, '', base)
  // An existing parent ref passes the exact-name check but prevents Git from
  // creating the nested ref during worktree add.
  git('branch', 'feature')
  const input = { action: 'create', branch: 'feature/retry', head }
  await assert.rejects(scopes.handle('root', input), /Git could not create/)
  assert.equal(git('branch', '--list', input.branch), '')
  assert.equal((await scopes.handle('root', { action: 'list' })).choices.length, 1)
  git('branch', '-d', 'feature')
  const created = await scopes.handle('root', input)
  const path = await scopes.lookup(created.selected)
  assert.equal(git('-C', path, 'branch', '--show-current'), input.branch)
  assert.equal(git('-C', path, 'rev-parse', 'HEAD'), head)
})

test('root, configured projects and package folders stay scoped after a directory is replaced', async (t) => {
  const { temp, cwd, base } = repo(t)
  const more = join(temp, 'configured')
  const pkg = join(cwd, 'subproject')
  mkdirSync(more)
  mkdirSync(pkg)
  writeFileSync(join(pkg, 'package.json'), '{}')
  symlinkSync(more, join(cwd, 'other'))
  const projects = await discoverProjects(cwd, more, base)
  const { choices } = await projects.handle('root', { action: 'list' })
  assert.deepEqual(choices.map((c) => c.path).sort(), [cwd, more, pkg].sort())
  const project = choices.find((c) => c.path === pkg)!
  assert.equal(project.branch, undefined)
  renameSync(pkg, pkg + '.previous')
  symlinkSync(more, pkg)
  await assert.rejects(projects.lookup(project.id), /unavailable/)
})

test('removed checkout IDs remain invalid when a different checkout reuses the path', async (t) => {
  const { cwd, git, base, head } = repo(t)
  const scopes = await discoverProjects(cwd, '', base)
  const { selected } = await scopes.handle('root', { action: 'create', branch: 'old', head })
  const path = await scopes.lookup(selected)
  git('worktree', 'remove', path)
  await assert.rejects(scopes.lookup(selected), /unavailable/)
  git('worktree', 'add', '-b', 'replacement', path, head)
  await assert.rejects(scopes.lookup(selected), /unavailable/)
  await assert.rejects(
    scopes.handle(selected, { action: 'create', branch: 'unexpected', head }),
    /no longer available/,
  )
  const list = await scopes.handle('root', { action: 'list' })
  const replacement = list.choices.find((c) => c.path === path)!
  assert.equal(replacement.branch, 'replacement')
  assert.notEqual(replacement.id, selected)
  assert.equal(await scopes.lookup(replacement.id), path)
  await assert.rejects(scopes.lookup(selected), /unavailable/)
  assert.equal(git('branch', '--list', 'unexpected'), '')
})

test('stale HEAD is rejected and a new checkout preserves staged, unstaged and untracked files', async (t) => {
  const { cwd, git, base, head } = repo(t)
  const scopes = await discoverProjects(cwd, '', base)
  const before = await scopes.handle('root', { action: 'list' })
  assert.equal(before.choices[0].head, head)
  writeFileSync(join(cwd, 'file.ts'), 'committed')
  git('commit', '-qam', 'advance')
  await assert.rejects(
    scopes.handle('root', { action: 'create', branch: 'stale', head }),
    /Refresh/,
  )
  assert.equal(existsSync(base), false)
  assert.equal(git('branch', '--list', 'stale'), '')
  const current = git('rev-parse', 'HEAD')
  writeFileSync(join(cwd, 'file.ts'), 'staged')
  git('add', 'file.ts')
  writeFileSync(join(cwd, 'file.ts'), 'unstaged')
  writeFileSync(join(cwd, 'local.only'), 'untracked')
  const created = await scopes.handle('root', {
    action: 'create',
    branch: 'new-work',
    head: current,
  })
  const path = await scopes.lookup(created.selected)
  assert.equal(git('-C', path, 'rev-parse', 'HEAD'), current)
  assert.equal(readFileSync(join(path, 'file.ts'), 'utf8'), 'committed')
  assert.equal(existsSync(join(path, 'local.only')), false)
  assert.equal(git('show', ':file.ts'), 'staged')
  assert.equal(readFileSync(join(cwd, 'file.ts'), 'utf8'), 'unstaged')
  assert.equal(readFileSync(join(cwd, 'local.only'), 'utf8'), 'untracked')
  assert.equal(git('branch', '--show-current'), 'main')
  assert.equal(git('rev-parse', 'HEAD'), current)
  const reopened = await discoverProjects(cwd, '', base)
  assert.equal(await reopened.lookup(created.selected), path)
})

test('worktree creation cannot follow a symlink from its storage root or per-project directory', async (t) => {
  const { cwd, base, git, head, temp } = repo(t)
  const outside = join(temp, 'untouched')
  mkdirSync(outside)
  symlinkSync(outside, base)
  const scopes = await discoverProjects(cwd, '', base)
  await assert.rejects(
    scopes.handle('root', { action: 'create', branch: 'redirected', head }),
    /without links/,
  )
  assert.deepEqual(readdirSync(outside), [])
  assert.equal(git('branch', '--list', 'redirected'), '')
  rmSync(base)
  const first = await scopes.handle('root', { action: 'create', branch: 'first', head })
  const path = await scopes.lookup(first.selected)
  git('worktree', 'remove', path)
  git('branch', '-d', 'first')
  symlinkSync(outside, path)
  await assert.rejects(
    scopes.handle('root', { action: 'create', branch: 'first', head }),
    /already in use/,
  )
  assert.equal(git('branch', '--list', 'first'), '')
  const parent = join(base, readdirSync(base)[0])
  renameSync(parent, parent + '.old')
  symlinkSync(outside, parent)
  await assert.rejects(
    scopes.handle('root', { action: 'create', branch: 'redirected', head }),
    /without links/,
  )
  assert.deepEqual(readdirSync(outside), [])
  assert.equal(git('branch', '--list', 'redirected'), '')
})

test('a replaced root cannot silently rebind a running workspace', async (t) => {
  const { cwd, base, temp } = repo(t)
  const other = join(temp, 'configured')
  mkdirSync(other)
  const scopes = await discoverProjects(cwd, other, base)
  const list = await scopes.handle('root', { action: 'list' })
  const id = list.choices.find((c) => c.path === other)!.id
  renameSync(cwd, cwd + '.old')
  mkdirSync(cwd)
  await assert.rejects(scopes.checkout(id), /unavailable/)
  await assert.rejects(scopes.lookup('root'), /unavailable/)
  await assert.rejects(scopes.handle('root', { action: 'list' }), /unavailable/)
  renameSync(cwd, cwd + '.replacement')
  renameSync(cwd + '.old', cwd)
  assert.equal(await scopes.lookup(id), other)
})

test('linked checkout registration must still point to the same repository', async (t) => {
  const { cwd, git, temp, head, base } = repo(t)
  const path = join(temp, 'linked')
  git('worktree', 'add', '--detach', path, head)
  const projects = await discoverProjects(cwd, '', base)
  const list = await projects.handle('root', { action: 'list' })
  const link = list.choices.find((c) => c.path === path)!
  assert.equal(await projects.lookup(link.id), path)
  renameSync(join(path, '.git'), join(path, '.git.old'))
  git('init', '-q', '-b', 'other', path)
  await assert.rejects(projects.lookup(link.id), /unavailable/)
  const refreshed = await projects.handle('root', { action: 'list' })
  assert.deepEqual(
    refreshed.choices.map((c) => c.path),
    [cwd],
  )
  await assert.rejects(projects.lookup(link.id), /unavailable/)
})

test('unborn HEAD, invalid branches and unrequested paths never allocate storage', async (t) => {
  const { cwd, temp, base, head } = repo(t)
  const scope = await discoverProjects(cwd, '', base)
  for (const branch of [
    'history/..',
    'bad//branch',
    'HEAD',
    '/absolute',
    '--check',
    'hello world',
  ]) {
    await assert.rejects(scope.handle('root', { action: 'create', head, branch }))
  }
  await assert.rejects(
    scope.handle('root', { action: 'create', head, branch: 'valid', path: temp }),
  )
  const empty = join(temp, 'empty')
  execFileSync('git', ['init', '-q', '-b', 'main', empty], {
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  })
  const initial = await discoverProjects(empty, '', base)
  const { choices } = await initial.handle('root', { action: 'list' })
  assert.equal(choices[0].head, undefined)
  await assert.rejects(
    initial.handle('root', { action: 'create', head: '0'.repeat(40), branch: 'new' }),
    /committed checkout/,
  )
  assert.equal(existsSync(base), false)
})

test('checkout preview reports local divergence, both change layers and conflicts without paths or writes', async (t) => {
  const { cwd, git, base } = repo(t)
  git('checkout', '-qb', 'upstream')
  writeFileSync(join(cwd, 'file.ts'), 'theirs')
  git('commit', '-qam', 'theirs')
  git('checkout', '-q', 'main')
  git('branch', '--set-upstream-to', 'upstream')
  writeFileSync(join(cwd, 'file.ts'), 'ours')
  git('commit', '-qam', 'ours')
  const scopes = await discoverProjects(cwd, '', base)
  const input = { id: 'root', branch: 'main', head: git('rev-parse', 'HEAD') }
  const clean = await scopes.preview('root', input)
  assert.deepEqual(clean.tracking, { phase: 'tracked', upstream: 'upstream', ahead: 1, behind: 1 })
  assert.equal(clean.staged + clean.unstaged + clean.untracked + clean.conflicts, 0)
  assert.throws(() => git('merge', 'upstream'))
  writeFileSync(join(cwd, 'sensitive file'), 'secret')
  git('add', 'sensitive file')
  writeFileSync(join(cwd, 'sensitive file'), 'another secret')
  writeFileSync(join(cwd, 'private\nname'), 'hidden')
  const index = join(cwd, '.git', 'index')
  const before = readFileSync(index)
  const status = await scopes.preview('root', input)
  assert.deepEqual(status, { ...clean, staged: 1, unstaged: 1, untracked: 1, conflicts: 1 })
  assert.doesNotMatch(JSON.stringify(status), /secret|private|sensitive|file.ts|hidden/)
  assert.deepEqual(readFileSync(index), before)
  await assert.rejects(scopes.preview('root', { ...input, path: cwd }))
  await assert.rejects(
    scopes.preview('root', { ...input, head: '0'.repeat(40) }),
    /Refresh checkouts/,
  )
  await assert.rejects(scopes.preview('root', { ...input, branch: 'other' }), /Refresh checkouts/)
})

test('preview reads only a selected live checkout and rejects removed, replaced or unsafe targets', async (t) => {
  const { cwd, git, base, temp, head } = repo(t)
  const linked = join(temp, 'detached')
  git('worktree', 'add', '--detach', linked, head)
  const scopes = await discoverProjects(cwd, '', base)
  const list = await scopes.handle('root', { action: 'list' })
  const id = list.choices.find((c) => c.path === linked)!.id
  const input = { id, branch: 'Detached HEAD', head }
  git('worktree', 'lock', '--reason', 'private reason', linked)
  const status = await scopes.preview('root', input)
  assert.equal(status.locked, true)
  assert.equal(status.tracking.phase, 'unavailable')
  assert.doesNotMatch(JSON.stringify(status), /private reason/)
  git('config', 'filter.local.clean', 'cat')
  await assert.rejects(scopes.preview('root', input), /external filters/)
  git('config', '--unset', 'filter.local.clean')
  git('worktree', 'unlock', linked)
  git('worktree', 'remove', linked)
  await assert.rejects(scopes.preview('root', input), /Refresh checkouts/)
  git('worktree', 'add', '--detach', linked, head)
  await assert.rejects(scopes.preview('root', input), /Refresh checkouts/)
  await assert.rejects(
    scopes.preview(id, { id: 'root', branch: 'main', head }),
    /Refresh checkouts/,
  )
})

test('preview rejects same-commit switches between detached HEAD and similarly named branches', async (t) => {
  const { cwd, git, base, head } = repo(t)
  const scopes = await discoverProjects(cwd, '', base)
  const detached = { id: 'root', branch: 'Detached HEAD', head }
  for (const branch of ['(detached)', 'Detached']) {
    git('switch', '-c', branch)
    const named = { ...detached, branch }
    assert.equal((await scopes.preview('root', named)).branch, branch)
    await assert.rejects(scopes.preview('root', detached), /Refresh checkouts/)
    git('switch', '--detach')
    await assert.rejects(scopes.preview('root', named), /Refresh checkouts/)
    assert.equal((await scopes.preview('root', detached)).branch, detached.branch)
  }
})

test('preview handles unborn branches and a rename whose old name resembles another status record', async (t) => {
  const { cwd, base, git } = repo(t)
  git('checkout', '--orphan', 'initial')
  git('mv', 'file.ts', '? not-untracked')
  const scopes = await discoverProjects(cwd, '', base)
  const input = { id: 'root', branch: 'initial', head: null }
  const unborn = await scopes.preview('root', input)
  assert.equal(unborn.staged, 1)
  assert.equal(unborn.untracked, 0)
  assert.equal(unborn.tracking.phase, 'unavailable')
  git('commit', '-qm', 'initial')
  await assert.rejects(scopes.preview('root', input), /Refresh checkouts/)
  git('mv', '? not-untracked', 'new name')
  const renamed = await scopes.preview('root', { ...input, head: git('rev-parse', 'HEAD') })
  assert.equal(renamed.staged, 1)
  assert.equal(renamed.untracked, 0)
})

async function reviewedSelection(cwd: string, include: (f: TreeFile) => boolean = () => true) {
  const tree = await workingTree(cwd, {})
  assert.ok('repository' in tree && tree.repository)
  const selected = tree.files.filter(include)
  assert.ok(selected.length)
  const scope = selected.every((file) => file.scope === selected[0].scope)
    ? selected[0].scope
    : 'combined'
  const files = await Promise.all(
    selected.map(async (file) => {
      const diff = await workingTree(cwd, {
        id: file.id,
        ...(file.scope === 'untracked' ? { preview: 'untracked' } : {}),
      })
      assert.ok('revision' in diff && diff.revision)
      return { id: file.id, revision: diff.revision }
    }),
  )
  return { action: 'export', scope, files } as const
}

test('worktree transfer stages only reviewed changes on the pinned commit, one branch for concurrent retries', async (t) => {
  const { cwd, git, base, head, temp } = repo(t)
  writeFileSync(join(cwd, 'file.ts'), 'staged\n')
  git('add', 'file.ts')
  writeFileSync(join(cwd, 'file.ts'), 'later edit')
  writeFileSync(join(cwd, 'new ü name.ts'), 'new text')
  writeFileSync(join(cwd, 'empty'), '')
  writeFileSync(join(cwd, 'scratch'), 'private data')
  const index = readFileSync(join(cwd, '.git/index'))
  const projects = await discoverProjects(cwd, '', base)
  const selection = await reviewedSelection(
    cwd,
    (f) => f.scope !== 'unstaged' && f.path !== 'scratch',
  )
  const input = { action: 'transfer', head, branch: 'repair/ledger', selection }
  const [created, retry] = await Promise.allSettled([
    projects.handle('root', input),
    projects.handle('root', input),
  ])
  assert.equal(
    created.status,
    'fulfilled',
    created.status === 'rejected' ? String(created.reason) : '',
  )
  assert.equal(retry.status, 'rejected')
  assert.equal(created.value.transfer?.phase, 'staged')
  const target = await projects.lookup(created.value.selected)
  assert.ok(target.startsWith(temp))
  assert.equal(git('-C', target, 'rev-parse', 'HEAD'), head)
  assert.equal(git('-C', target, 'symbolic-ref', '--short', 'HEAD'), input.branch)
  assert.equal(git('-C', target, 'diff', '--name-only'), '')
  assert.equal(
    git('-C', target, '-c', 'core.quotePath=false', 'diff', '--cached', '--name-only'),
    'empty\nfile.ts\nnew ü name.ts',
  )
  assert.equal(readFileSync(join(target, 'file.ts'), 'utf8'), 'staged\n')
  assert.equal(readFileSync(join(target, 'new ü name.ts'), 'utf8'), 'new text')
  assert.equal(existsSync(join(target, 'scratch')), false)
  assert.deepEqual(readFileSync(join(cwd, '.git/index')), index)
  assert.equal(readFileSync(join(cwd, 'file.ts'), 'utf8'), 'later edit')
  assert.equal(git('branch', '--show-current'), 'main')
})
test('transfer blocks changed bytes, missing staged base, invalid data and stale heads before creating a branch', async (t) => {
  const { cwd, git, base, head } = repo(t)
  const projects = await discoverProjects(cwd, '', base)
  writeFileSync(join(cwd, 'file.ts'), 'edit')
  const selection = await reviewedSelection(cwd)
  const input = { action: 'transfer', branch: 'retry', head, selection }
  await assert.rejects(projects.handle('root', { ...input, patch: 'user bytes' }))
  await assert.rejects(projects.handle('root', { ...input, head: 'a'.repeat(40) }), /changed/)
  writeFileSync(join(cwd, 'file.ts'), 'new edit')
  await assert.rejects(projects.handle('root', input), /no longer match|changed/)
  git('add', 'file.ts')
  writeFileSync(join(cwd, 'file.ts'), 'newer edit')
  const partial = await reviewedSelection(cwd, (f) => f.scope === 'unstaged')
  await assert.rejects(projects.handle('root', { ...input, selection: partial }), /staged changes/)
  assert.equal(git('branch', '--list', 'retry'), '')
  assert.equal(existsSync(base), false)
})
test('a dirty destination survives staging failure and returns a recoverable checkout', async (t) => {
  const { cwd, git, head, temp } = repo(t)
  writeFileSync(join(cwd, 'file.ts'), 'proposed')
  const prepared = await prepareTransfer(cwd, head, await reviewedSelection(cwd))
  const path = join(temp, 'new')
  git('worktree', 'add', '-b', 'review', path, head)
  writeFileSync(join(path, 'file.ts'), 'new operator edit')
  const result = await stageTransfer(path, 'review', head, prepared, () => {})
  assert.equal(result.phase, 'incomplete')
  assert.equal(readFileSync(join(path, 'file.ts'), 'utf8'), 'new operator edit')
  assert.equal(git('-C', path, 'diff', '--cached', '--name-only'), '')
})
test('a concurrent replacement of staged hunks cannot appear as a verified transfer', async (t) => {
  const { cwd, git, head, temp } = repo(t)
  writeFileSync(join(cwd, 'file.ts'), 'reviewed')
  const prepared = await prepareTransfer(cwd, head, await reviewedSelection(cwd))
  const path = join(temp, 'replacement')
  git('worktree', 'add', '-b', 'review', path, head)
  let replaced = false
  const result = await stageTransfer(path, 'review', head, prepared, () => {
    if (replaced || readFileSync(join(path, 'file.ts'), 'utf8') !== 'reviewed') return
    writeFileSync(join(path, 'file.ts'), 'replacement')
    git('-C', path, 'add', 'file.ts')
    replaced = true
  })
  assert.ok(replaced)
  assert.equal(result.phase, 'incomplete')
  assert.equal(git('-C', path, 'show', ':file.ts'), 'replacement')
})

test('a concurrent edit outside the reviewed hunk must also block verification', async (t) => {
  const { cwd, git, temp } = repo(t)
  const baseline = Array.from({ length: 18 }, (_, n) => 'line ' + n + '\n').join('')
  writeFileSync(join(cwd, 'file.ts'), baseline)
  git('commit', '-qam', 'long document')
  const head = git('rev-parse', 'HEAD')
  const reviewed = baseline.replace('line 5', 'reviewed')
  writeFileSync(join(cwd, 'file.ts'), reviewed)
  const prepared = await prepareTransfer(cwd, head, await reviewedSelection(cwd))
  const path = join(temp, 'concurrent')
  git('worktree', 'add', '-b', 'review', path, head)
  const result = await stageTransfer(path, 'review', head, prepared, () => {
    if (readFileSync(join(path, 'file.ts'), 'utf8') !== reviewed) return
    writeFileSync(join(path, 'file.ts'), reviewed + 'operator edit\n')
    git('-C', path, 'add', 'file.ts')
  })
  assert.equal(result.phase, 'incomplete')
  assert.equal(git('-C', path, 'show', ':file.ts'), reviewed + 'operator edit')
})

for (const intervention of ['delete before apply', 'edit after staging', 'switch after staging']) {
  test('transfer preserves concurrent changes during verification — ' + intervention, async (t) => {
    const { cwd, git, head, temp } = repo(t)
    writeFileSync(join(cwd, 'file.ts'), 'reviewed')
    const prepared = await prepareTransfer(cwd, head, await reviewedSelection(cwd))
    const path = join(temp, 'review')
    git('worktree', 'add', '-b', 'review', path, head)
    const file = join(path, 'file.ts')
    let guard = 0
    const result = await stageTransfer(path, 'review', head, prepared, () => {
      guard++
      if (guard === 2 && intervention === 'delete before apply') rmSync(file)
      if (guard === 4 && intervention === 'edit after staging') writeFileSync(file, 'operator')
      if (guard === 4 && intervention === 'switch after staging')
        git('-C', path, 'switch', '-c', 'other')
    })
    if (intervention === 'delete before apply') assert.equal(existsSync(file), false)
    if (intervention === 'edit after staging') assert.equal(readFileSync(file, 'utf8'), 'operator')
    if (intervention === 'switch after staging')
      assert.equal(git('-C', path, 'branch', '--show-current'), 'other')
    assert.equal(result.phase, 'incomplete')
  })
}

for (const guard of [4, 5]) {
  test(
    'transfer rejects a same-path staged replacement at verification guard ' + guard,
    async (t) => {
      const { cwd, git, head, temp } = repo(t)
      writeFileSync(join(cwd, 'file.ts'), 'reviewed')
      const prepared = await prepareTransfer(cwd, head, await reviewedSelection(cwd))
      const path = join(temp, 'late')
      git('worktree', 'add', '-b', 'review', path, head)
      let calls = 0
      const result = await stageTransfer(path, 'review', head, prepared, () => {
        if (++calls !== guard) return
        writeFileSync(join(path, 'file.ts'), 'operator')
        git('-C', path, 'add', 'file.ts')
      })
      assert.ok(calls >= guard)
      assert.equal(git('-C', path, 'show', ':file.ts'), 'operator')
      assert.equal(readFileSync(join(path, 'file.ts'), 'utf8'), 'operator')
      assert.equal(result.phase, 'incomplete')
    },
  )
}

for (const change of ['switch', 'delete']) {
  test('transfer rechecks the checkout after the final guard — ' + change, async (t) => {
    const { cwd, git, head, temp } = repo(t)
    writeFileSync(join(cwd, 'file.ts'), 'reviewed')
    const prepared = await prepareTransfer(cwd, head, await reviewedSelection(cwd))
    const path = join(temp, 'late')
    git('worktree', 'add', '-b', 'review', path, head)
    let calls = 0
    const result = await stageTransfer(path, 'review', head, prepared, () => {
      if (++calls !== 5) return
      if (change === 'switch') git('-C', path, 'switch', '-c', 'other')
      else rmSync(join(path, 'file.ts'))
    })
    assert.equal(result.phase, 'incomplete')
    assert.equal(git('-C', path, 'show', ':file.ts'), 'reviewed')
    if (change === 'switch') assert.equal(git('-C', path, 'branch', '--show-current'), 'other')
    else assert.equal(existsSync(join(path, 'file.ts')), false)
  })
}
