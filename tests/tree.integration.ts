import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workingTree } from '../server/workingTree.ts'
import { reviewDraft, type TreeFile } from '../shared/tree.ts'

function checkout(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-tree-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (path: string, value: string | Buffer) => writeFileSync(join(dir, path), value)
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
        cwd: dir,
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
        stdio: 'pipe',
      },
    )
  git('init', '-b', 'topic')
  return { dir, write, git }
}
async function status(cwd: string) {
  const tree = await workingTree(cwd, {})
  assert.ok('repository' in tree && tree.repository)
  return tree
}
async function diff(dir: string, file: TreeFile) {
  const change = await workingTree(dir, { id: file.id })
  assert.ok('patch' in change)
  return change
}

test('working tree isolates staged and unstaged patches, untracked files and review paths', async (t) => {
  const { dir, write, git } = checkout(t)
  const name = 'two words.ts'
  write(name, 'original\n')
  git('add', '--', name)
  assert.equal((await status(dir)).branch, 'topic')
  git('commit', '-m', 'initial')
  assert.equal((await status(dir)).files.length, 0)
  write(name, 'staged\n')
  git('add', '--', name)
  write(name, 'unstaged\n')
  write('notes.txt', 'PRIVATE CONTENT')
  const index = readFileSync(join(dir, '.git/index'))
  const tree = await status(dir)
  assert.equal(tree.branch, 'topic')
  assert.equal(tree.head?.length, 10)
  assert.equal(tree.files.length, 3)
  const [staged, unstaged, untracked] = tree.files
  assert.deepEqual(
    tree.files.map((f) => f.scope),
    ['staged', 'unstaged', 'untracked'],
  )
  assert.notEqual(staged.id, unstaged.id)
  assert.match((await diff(dir, staged)).patch, /-original\n\+staged/)
  assert.match((await diff(dir, unstaged)).patch, /-staged\n\+unstaged/)
  assert.doesNotMatch(JSON.stringify(tree), /PRIVATE CONTENT/)
  await assert.rejects(diff(dir, untracked), /tracked change/)
  const draft = reviewDraft(tree.files)!
  assert.equal(draft.profile, 'Reviewer')
  assert.equal(draft.title, 'Review 1 local file')
  assert.match(draft.instructions, /two words.ts/)
  assert.doesNotMatch(draft.instructions, /notes.txt/)
  assert.equal(reviewDraft([untracked]), undefined)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), index)
  assert.equal(readFileSync(join(dir, name), 'utf8'), 'unstaged\n')
})

test('working tree rejects arbitrary inputs, stale selections and parent directories', async (t) => {
  const { dir, write, git } = checkout(t)
  const child = join(dir, 'child')
  mkdirSync(child)
  assert.deepEqual(await workingTree(child, {}), { repository: false })
  for (const body of [
    { path: '../private' },
    { args: ['status'] },
    { cwd: '/' },
    { id: '*.ts' },
    null,
    { scope: 'staged' },
  ]) {
    await assert.rejects(workingTree(dir, body))
  }
  write('before', 'A\n')
  git('add', 'before')
  const tree = await status(dir)
  git('commit', '-m', 'before')
  await assert.rejects(diff(dir, tree.files[0]), /tracked change/)
  git('switch', '--detach')
  assert.equal((await status(dir)).branch, 'Detached HEAD')
})

test('working tree handles hostile pathspec characters, binary data, deletions and very large patches', async (t) => {
  const { dir, write, git } = checkout(t)
  const name = '*.ts'
  for (const filename of [name, 'other.ts', 'delete.ts', 'big.ts', 'blob', '-odd\nfile'])
    write(filename, 'original\n')
  git('add', '.')
  git('commit', '-m', 'initial')
  write(name, 'literal\n')
  write('other.ts', 'unrelated\n')
  write('-odd\nfile', 'odd\n')
  write('big.ts', 'long'.repeat(200000))
  write('blob', Buffer.from([0, 1, 2, 3]))
  git('rm', 'delete.ts')
  const tree = await status(dir)
  const file = (path: string) => tree.files.find((f) => f.path === path)!
  const patch = (await diff(dir, file(name))).patch
  assert.match(patch, /literal/)
  assert.doesNotMatch(patch, /unrelated/)
  assert.match((await diff(dir, file('-odd\nfile'))).patch, /odd/)
  assert.equal(file('delete.ts').status, 'Deleted')
  assert.match((await diff(dir, file('delete.ts'))).patch, /-original/)
  assert.match((await diff(dir, file('blob'))).notice!, /Binary/)
  assert.match((await diff(dir, file('big.ts'))).notice!, /512 KB/)
})
test('working tree never runs repository-defined filters, fsmonitor or external diffs', async (t) => {
  const { dir, write, git } = checkout(t)
  write('file', 'before')
  git('add', 'file')
  git('commit', '-m', 'initial')
  write('file', 'after')
  git('config', 'core.fsmonitor', 'touch ran-fsmonitor')
  git('config', 'diff.external', 'touch ran-external')
  const tree = await status(dir)
  await diff(
    dir,
    tree.files.find((f) => f.path === 'file')!,
  )
  git('config', 'filter.unsafe.clean', 'touch ran-clean')
  write('.gitattributes', 'file filter=unsafe\n')
  await assert.rejects(workingTree(dir, {}), /external Git filters/)
  for (const file of ['ran-clean', 'ran-external', 'ran-fsmonitor'])
    assert.equal(existsSync(join(dir, file)), false)
})

test('working tree bounds the change list and marks conflicts without constructing a two-way diff', async (t) => {
  const { dir, write, git } = checkout(t)
  write('merge.txt', 'start\n')
  git('add', 'merge.txt')
  git('commit', '-m', 'initial')
  git('switch', '-c', 'other')
  write('merge.txt', 'other\n')
  git('commit', '-am', 'other')
  git('switch', 'topic')
  write('merge.txt', 'topic\n')
  git('commit', '-am', 'topic')
  assert.throws(() => git('merge', 'other'))
  const conflict = (await status(dir)).files[0]
  assert.equal(conflict.status, 'Conflict')
  assert.equal(conflict.path, 'merge.txt')
  assert.match((await diff(dir, conflict)).notice!, /Unmerged/)
  mkdirSync(join(dir, 'changes'))
  for (let i = 0; i < 602; i++) write('changes/' + i, 'untracked')
  const limited = await status(dir)
  assert.equal(limited.files.length, 600)
  assert.equal(limited.omitted, 3)
})

import { codebase } from '../server/codebase.ts'
import { symlinkSync } from 'node:fs'
test('source browser restricts Git results, validates file identities and skips links', async (t) => {
  const { dir, write, git } = checkout(t)
  write('a.ts', 'export const a=1')
  write('credentials.ts', 'private')
  write('untracked.ts', 'untracked')
  write(
    'package.json',
    JSON.stringify({
      packageManager: 'pnpm@11',
      scripts: { test: 'vitest', 'lint:ui': 'eslint', dev: 'vite', 'test;start': 'x' },
    }),
  )
  git('add', 'a.ts', 'credentials.ts', 'package.json')
  const read = codebase(dir)
  const data = await read({})
  assert('files' in data)
  assert.deepEqual(
    data.files.map((f) => f.path),
    ['a.ts', 'package.json'],
  )
  assert.deepEqual(data.commands, ['pnpm run test', 'pnpm run lint:ui'])
  const id = data.files[0].id
  assert.deepEqual(await read({ id }), { name: 'a.ts', contents: 'export const a=1' })
  await assert.rejects(read({ path: '../a.ts' }))
  await assert.rejects(read({ id: '0'.repeat(64) }))
  rmSync(join(dir, 'a.ts'))
  symlinkSync(join(dir, 'untracked.ts'), join(dir, 'a.ts'))
  await assert.rejects(read({ id }))
})
test('folder source list skips hidden files, dependencies and build artifacts and bounds previews', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-plain-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const name of ['.config', 'node_modules', 'dist', 'src']) {
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, 'index.ts'), 'x'.repeat(200000))
  }
  const read = codebase(dir)
  const data = await read({})
  assert('files' in data && !data.tracked)
  assert.deepEqual(
    data.files.map((f) => f.path),
    ['src/index.ts'],
  )
  await assert.rejects(read({ id: data.files[0].id }), /192 KB/)
})

test('reviewed staged and unstaged downloads apply to their own base and preserve the original checkout', async (t) => {
  const { dir, write, git } = checkout(t)
  const literal = '-*.ts'
  for (const name of [literal, 'two words.ts', 'other.ts', 'remove', 'line\nbreak'])
    write(name, 'original\n')
  git('add', '.')
  git('commit', '-m', 'base')
  git('config', 'diff.noprefix', 'true')
  write(literal, 'staged\n')
  write('two words.ts', 'added\n')
  write('other.ts', 'not selected\n')
  write('line\nbreak', 'changed\n')
  git('rm', 'remove')
  git('add', '.')
  write(literal, 'work\n')
  write('two words.ts', 'edited\n')
  const before = readFileSync(join(dir, '.git/index'))
  const tree = await status(dir)
  async function bundle(scope: 'staged' | 'unstaged') {
    const chosen = tree.files.filter((file) => file.scope === scope && file.path !== 'other.ts')
    const files = await Promise.all(
      chosen.map(async (file) => ({ id: file.id, revision: (await diff(dir, file)).revision! })),
    )
    const query = { action: 'export', scope, files: files.reverse() }
    const result = await workingTree(dir, query)
    assert.ok('patch' in result && result.patch)
    assert.doesNotMatch(result.patch, /not selected/)
    return { query, patch: result.patch }
  }
  const staged = await bundle('staged')
  const unstaged = await bundle('unstaged')
  assert.match(staged.patch, /\+staged\n/)
  assert.match(unstaged.patch, /-staged\n\+work/)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), before)
  assert.equal(readFileSync(join(dir, literal), 'utf8'), 'work\n')
  // Reconstruct HEAD in an independent worktree, then the staged base.
  const target = join(dir, 'check')
  git('worktree', 'add', '--detach', target, 'HEAD')
  write('first.patch', staged.patch)
  write('second.patch', unstaged.patch)
  git('-C', target, 'apply', '--check', join(dir, 'first.patch'))
  git('-C', target, 'apply', join(dir, 'first.patch'))
  git('-C', target, 'apply', '--check', join(dir, 'second.patch'))
  const { query } = unstaged
  await assert.rejects(workingTree(dir, { ...query, files: [] }))
  await assert.rejects(
    workingTree(dir, { ...query, files: [query.files[0], query.files[0]] }),
    /no longer/,
  )
  await assert.rejects(workingTree(dir, { ...query, scope: 'staged' }), /no longer/)
  await assert.rejects(
    workingTree(dir, { ...query, files: [{ ...query.files[0], path: '../secret' }] }),
  )
  write(literal, 'work after review\n')
  await assert.rejects(workingTree(dir, query), /no longer/)
  write(literal, Buffer.from([0, 1]))
  await assert.rejects(workingTree(dir, query), /Binary/)
  git('add', '.')
  await assert.rejects(workingTree(dir, query), /no longer/)
})

test('export rejects oversized sets without a partial patch', async (t) => {
  const { dir, git, write } = checkout(t)
  for (let i = 0; i < 9; i++) write(i + '.txt', 'a'.repeat(480000))
  git('add', '.')
  const tree = await status(dir)
  const files = tree.files.map((file) => ({ id: file.id, revision: '1'.repeat(64) }))
  await assert.rejects(workingTree(dir, { action: 'export', scope: 'staged', files }), /4 MB/)
})
test('a commit between listing, reviewing and exporting invalidates both earlier snapshots', async (t) => {
  const { dir, write, git } = checkout(t)
  write('a', 'hello')
  git('add', 'a')
  git('commit', '-m', 'first')
  write('a', 'world')
  const tree = await status(dir)
  const { id } = tree.files[0]
  const preview = await diff(dir, tree.files[0])
  git('commit', '--allow-empty', '-m', 'different base')
  await assert.rejects(workingTree(dir, { id, head: tree.head }), /no longer match/)
  await assert.rejects(
    workingTree(dir, {
      action: 'export',
      scope: 'unstaged',
      files: [{ id, revision: preview.revision }],
    }),
    /no longer match/,
  )
})

import { chmodSync, statSync } from 'node:fs'
test('new files require explicit preview, apply byte-for-byte and preserve executable mode', async (t) => {
  const { dir, write, git } = checkout(t)
  write('base', 'base')
  git('add', 'base')
  git('commit', '-m', 'base')
  const index = readFileSync(join(dir, '.git/index'))
  const data = new Map([
    ['-*.ts', 'without newline'],
    ['two words.txt', 'crlf\r\n'],
    ['line\n"break', 'unicode Ω\n\n'],
    ['empty', ''],
    ['run.sh', '#!/bin/sh\ntrue\n'],
  ])
  for (const [name, body] of data) write(name, body)
  chmodSync(join(dir, 'run.sh'), 0o755)
  const tree = await status(dir)
  const files = []
  for (const file of tree.files) {
    await assert.rejects(diff(dir, file), /tracked change/)
    const result = await workingTree(dir, { preview: 'untracked', id: file.id })
    assert.ok('patch' in result && result.revision)
    files.push({ id: file.id, revision: result.revision })
  }
  assert.equal(files.length, data.size)
  const selection = { action: 'export', scope: 'untracked', files }
  const result = await workingTree(dir, selection)
  assert.ok('patch' in result && result.patch)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), index)
  const target = join(dir, 'independent')
  git('worktree', 'add', '--detach', target, 'HEAD')
  write('download.patch', result.patch)
  git('-C', target, 'apply', '--check', join(dir, 'download.patch'))
  git('-C', target, 'apply', join(dir, 'download.patch'))
  for (const [name, body] of data) assert.equal(readFileSync(join(target, name), 'utf8'), body)
  assert.ok(statSync(join(target, 'run.sh')).mode & 0o100)
  chmodSync(join(dir, 'run.sh'), 0o644)
  await assert.rejects(workingTree(dir, selection), /no longer/)
  chmodSync(join(dir, 'run.sh'), 0o755)
  write('empty', 'changed')
  await assert.rejects(workingTree(dir, selection), /no longer/)
  write('empty', '')
  write('.gitignore', 'empty\n')
  await assert.rejects(workingTree(dir, selection), /no longer/)
})
test('new file preview excludes sensitive, large, ignored, nested, linked and binary files', async (t) => {
  const { dir, git, write } = checkout(t)
  for (const name of [
    '.env.local',
    'credentials.json',
    'id_ed25519',
    'secret.env',
    'client.pem',
    'access-token.ts',
  ])
    write(name, 'hidden')
  write('binary', Buffer.from([0, 1, 2]))
  write('invalid', Buffer.from([255]))
  write('big', 'b'.repeat(192 * 1024 + 1))
  write('.gitignore', 'ignored\n')
  write('ignored', 'private')
  mkdirSync(join(dir, 'nested'))
  git('init', 'nested')
  write('nested/module.ts', 'private')
  symlinkSync(join(dir, 'ignored'), join(dir, 'link.ts'))
  symlinkSync(join(dir, 'nested'), join(dir, 'folder'))
  const tree = await status(dir)
  assert.ok(tree.files.length >= 10)
  for (const file of tree.files) {
    assert.ok(!['ignored', 'nested/module.ts', 'folder/module.ts'].includes(file.path))
    await assert.rejects(workingTree(dir, { preview: 'untracked', id: file.id }))
  }
  await assert.rejects(
    workingTree(dir, { preview: 'untracked', id: tree.files[0].id, path: '../escape' }),
  )
})

test('a combined delivery replays staged, unstaged and new files against HEAD without touching the index', async (t) => {
  const { dir, write, git } = checkout(t)
  write('totals.ts', 'old total\n')
  write('cart.ts', 'old cart\n')
  git('add', '.')
  git('commit', '-m', 'baseline')
  write('totals.ts', 'staged total\n')
  git('add', 'totals.ts')
  write('cart.ts', 'new cart\n')
  write('cart.test.ts', 'new assertion\n')
  const before = readFileSync(join(dir, '.git/index'))
  const tree = await status(dir)
  async function review(file: TreeFile) {
    const change = await workingTree(dir, {
      id: file.id,
      preview: file.scope === 'untracked' ? 'untracked' : undefined,
    })
    assert.ok('patch' in change && change.revision)
    return { id: file.id, revision: change.revision }
  }
  const files = await Promise.all(tree.files.map(review))
  assert.equal(files.length, 3)
  const request = { action: 'export', scope: 'combined', files }
  const result = await workingTree(dir, request)
  assert.ok('patch' in result && result.patch)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), before)
  const target = join(dir, 'clean')
  git('worktree', 'add', '--detach', target, 'HEAD')
  write('delivery.patch', result.patch)
  git('-C', target, 'apply', '--check', join(dir, 'delivery.patch'))
  git('-C', target, 'apply', join(dir, 'delivery.patch'))
  for (const path of ['totals.ts', 'cart.ts', 'cart.test.ts'])
    assert.deepEqual(readFileSync(join(target, path)), readFileSync(join(dir, path)))
  write('cart.test.ts', 'stale test\n')
  await assert.rejects(workingTree(dir, request), /no longer/)
  write('cart.test.ts', 'new assertion\n')
  write('totals.ts', 'second edit\n')
  const current = await status(dir)
  const partial = current.files.find((f) => f.path === 'totals.ts' && f.scope === 'unstaged')!
  const unstaged = await review(partial)
  await assert.rejects(workingTree(dir, { ...request, files: [...files, unstaged] }), /overlap/)
  await assert.rejects(
    workingTree(dir, {
      ...request,
      files: [
        unstaged,
        files.find((f) => f.id === tree.files.find((row) => row.scope === 'untracked')!.id)!,
      ],
    }),
    /staged/,
  )
})

test('Builder checkout distinguishes a literal (detached) branch from detached HEAD', async (t) => {
  const { builderCheckout } = await import('../server/builderCheckout.ts')
  const { dir, git } = checkout(t)
  git('switch', '-c', '(detached)')
  assert.equal((await status(dir)).branch, '(detached)')
  git('commit', '--allow-empty', '-qm', 'baseline')
  const branch = await builderCheckout(dir, 'pending')
  git('switch', '--detach')
  const detached = await builderCheckout(dir, 'pending')
  assert.equal(branch.git?.commit, detached.git?.commit)
  assert.notEqual(branch.revision, detached.revision)
  assert.equal(branch.git?.branch, '(detached)')
  assert.equal(detached.git?.branch, 'Detached HEAD')
  assert.equal((await status(dir)).branch, 'Detached HEAD')
})

test('Builder approvals bind the proposal and complete Git status without exposing filenames', async (t) => {
  const { builderCheckout } = await import('../server/builderCheckout.ts')
  const { dir, write, git } = checkout(t)
  const preview = (proposal = 'pending') => builderCheckout(dir, proposal)
  const empty = await preview()
  assert.equal(empty.git?.branch, 'topic')
  assert.equal(empty.git?.head, undefined)
  assert.notEqual(empty.revision, (await preview('second')).revision)
  write('private-file.txt', 'base')
  const untracked = await preview()
  assert.notEqual(empty.revision, untracked.revision)
  assert.equal(untracked.git?.untracked, 1)
  assert.ok(!JSON.stringify(untracked).includes('private-file'))
  git('add', '.')
  const first = await preview()
  assert.equal(first.git?.staged, 1)
  write('private-file.txt', 'new index')
  git('add', '.')
  const second = await preview()
  assert.deepEqual(second.git, first.git)
  assert.notEqual(second.revision, first.revision)
  git('commit', '-qm', 'initial')
  const clean = await preview()
  git('switch', '-qc', 'other')
  const switched = await preview()
  assert.equal(clean.git?.head, switched.git?.head)
  assert.notEqual(clean.revision, switched.revision)
  git('commit', '--allow-empty', '-qm', 'other')
  assert.notEqual(switched.revision, (await preview()).revision)
  for (let n = 0; n < 605; n++) write('file-' + n, '')
  const many = await preview()
  assert.equal(many.git?.omitted, 5)
  write('z-new', '')
  assert.notEqual(many.revision, (await preview()).revision)
})
