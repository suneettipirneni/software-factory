import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { channel } from 'node:diagnostics_channel'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { branchReview } from '../server/branchReview.ts'
import type { BranchSelection } from '../shared/branchReview.ts'

function checkout(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory branch-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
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
      .toString()
      .trim()
  const write = (path: string, content: string | Buffer) => writeFileSync(join(dir, path), content)
  const commit = (message: string) => {
    git('add', '-A')
    git('commit', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-b', 'main')
  write('tracked', 'original\n')
  const ancestor = commit('initial')
  git('switch', '-c', 'topic')
  const refs = async () => {
    const data = await branchReview(dir, { action: 'refs' })
    assert.ok('refs' in data)
    return data
  }
  const select = async (base = 'refs/heads/main'): Promise<BranchSelection> => {
    const { branch, head, refs: rows } = await refs()
    const target = rows.find((r) => r.ref === base)
    assert.ok(target)
    return { branch, head, base, tip: target.oid }
  }
  const compare = async (pin: BranchSelection) => {
    const data = await branchReview(dir, { action: 'compare', ...pin })
    assert.ok('files' in data)
    return data
  }
  const patch = async (pin: BranchSelection, id: string) => {
    const data = await branchReview(dir, { action: 'patch', ...pin, id })
    assert.ok('patch' in data)
    return data
  }
  return { dir, git, write, commit, ancestor, refs, select, compare, patch }
}

test('local and tracking refs exclude symbols, tags and current branch, detached HEAD remains selectable', async (t) => {
  const { git, refs, select, compare, ancestor } = checkout(t)
  git('tag', 'tag')
  git('update-ref', 'refs/remotes/origin/main', ancestor)
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  assert.deepEqual(await refs(), {
    branch: 'refs/heads/topic',
    head: ancestor,
    omitted: 0,
    refs: [
      { ref: 'refs/heads/main', oid: ancestor },
      { ref: 'refs/remotes/origin/main', oid: ancestor },
    ],
  })
  git('switch', '--detach', ancestor)
  const pin = await select('refs/remotes/origin/main')
  assert.equal(pin.branch, 'HEAD')
  assert.deepEqual(await compare(pin), {
    ...pin,
    ancestor,
    ahead: 0,
    behind: 0,
    commits: [],
    files: [],
    omitted: 0,
  })
})

test('diverged branches count both sides but review committed topic changes only, without modifying the index', async (t) => {
  const { dir, git, write, commit, ancestor, select, compare, patch } = checkout(t)
  git('switch', 'main')
  write('base-only', 'base')
  commit('other side')
  git('switch', 'topic')
  write('tracked', 'committed\n')
  const first = commit('first')
  write('binary', Buffer.from([0, 1, 2]))
  const second = commit('second')
  write('tracked', 'staged secret\n')
  git('add', 'tracked')
  write('tracked', 'unstaged secret\n')
  write('untracked', 'private')
  git('config', 'diff.external', 'false')
  const index = readFileSync(join(dir, '.git/index'))
  const pin = await select()
  const review = await compare(pin)
  assert.equal(review.ancestor, ancestor)
  assert.equal(review.ahead, 2)
  assert.equal(review.behind, 1)
  assert.deepEqual(review.commits, [
    { oid: second, subject: 'second' },
    { oid: first, subject: 'first' },
  ])
  assert.deepEqual(
    review.files.map(({ path, additions, deletions, binary }) => [
      path,
      additions,
      deletions,
      binary,
    ]),
    [
      ['binary', 0, 0, true],
      ['tracked', 1, 1, false],
    ],
  )
  const binary = await patch(pin, review.files[0].id)
  assert.equal(binary.patch, '')
  assert.match(binary.notice!, /Binary/)
  const text = await patch(pin, review.files[1].id)
  assert.match(text.patch, /-original\n\+committed/)
  assert.doesNotMatch(text.patch, /secret|private|base-only/)
  assert.deepEqual(readFileSync(join(dir, '.git/index')), index)
})

test('NUL-delimited literal paths isolate wildcard names, tabs, newlines and file-to-directory changes', async (t) => {
  const { dir, write, commit, select, compare, patch } = checkout(t)
  const name = ':(glob)*\t\n.txt'
  write(name, 'exact\n')
  write('other.txt', 'not selected')
  rmSync(join(dir, 'tracked'))
  mkdirSync(join(dir, 'tracked'))
  write('tracked/child', 'not selected')
  commit('unusual names')
  const pin = await select()
  const review = await compare(pin)
  const preview = async (path: string) =>
    (await patch(pin, review.files.find((f) => f.path === path)!.id)).patch
  const literal = await preview(name)
  assert.match(literal, /\+exact/)
  assert.doesNotMatch(literal, /not selected/)
  const deleted = await preview('tracked')
  assert.match(deleted, /-original/)
  assert.doesNotMatch(deleted, /child|not selected/)
})

test('strict requests reject invalid IDs, shortcuts, stale names, moved tips and changed heads', async (t) => {
  const { dir, git, write, commit, select, compare, patch, ancestor } = checkout(t)
  write('tracked', 'next')
  commit('next')
  const pin = await select()
  const id = (await compare(pin)).files[0].id
  for (const body of [
    { action: 'refs', fetch: true },
    { action: 'compare', ...pin, head: pin.head.slice(0, 10) },
    { action: 'compare', ...pin, base: 'main' },
    { action: 'patch', ...pin, id, path: 'tracked' },
  ])
    await assert.rejects(branchReview(dir, body), { name: 'ZodError' })
  await assert.rejects(patch(pin, 'f'.repeat(64)), /Refresh/)
  git('switch', '-c', 'same')
  await assert.rejects(compare(pin), /Refresh/)
  await assert.rejects(patch(pin, id), /Refresh/)
  await assert.rejects(patch(await select(), id), /Refresh/)
  git('switch', 'topic')
  git('branch', '-f', 'main', pin.head)
  await assert.rejects(compare(pin), /Refresh/)
  git('branch', '-f', 'main', ancestor)
  write('tracked', 'another')
  commit('another')
  await assert.rejects(patch(pin, id), /Refresh/)
  git('branch', '-D', 'main')
  await assert.rejects(compare(pin), /Refresh/)
})

test('a same-commit switch during patch generation invalidates the pending response', async (t) => {
  const { dir, git, write, commit, select, compare, patch } = checkout(t)
  write('tracked', 'next')
  commit('next')
  git('branch', 'other')
  const pin = await select()
  const id = (await compare(pin)).files[0].id
  const spawning = channel('tracing:child_process.spawn:start')
  const switchBranch = (message: unknown) => {
    const { options } = message as { options: { args: string[]; cwd: string } }
    if (options.cwd === dir && options.args.includes('--patch'))
      git('symbolic-ref', 'HEAD', 'refs/heads/other')
  }
  spawning.subscribe(switchBranch)
  try {
    await assert.rejects(patch(pin, id), /Refresh/)
  } finally {
    spawning.unsubscribe(switchBranch)
  }
  assert.equal(git('branch', '--show-current'), 'other')
  assert.equal((await compare(await select())).branch, 'refs/heads/other')
})

test('unrelated histories and nested non-repository directories cannot produce comparisons', async (t) => {
  const { dir, git, write, commit, select, compare } = checkout(t)
  git('switch', '--orphan', 'independent')
  write('other', 'unrelated')
  commit('new root')
  await assert.rejects(compare(await select()), /common ancestor/)
  mkdirSync(join(dir, 'nested'))
  await assert.rejects(branchReview(join(dir, 'nested'), { action: 'refs' }))
})

test('criss-cross merges without a unique ancestor are rejected', async (t) => {
  const { git, ancestor, compare, select } = checkout(t)
  const tree = git('rev-parse', 'HEAD^{tree}')
  const left = git('commit-tree', tree, '-p', ancestor, '-m', 'left')
  const right = git('commit-tree', tree, '-p', ancestor, '-m', 'right')
  const a = git('commit-tree', tree, '-p', left, '-p', right, '-m', 'merge A')
  const b = git('commit-tree', tree, '-p', right, '-p', left, '-m', 'merge B')
  git('update-ref', 'refs/heads/topic', a)
  git('update-ref', 'refs/heads/main', b)
  await assert.rejects(compare(await select()), /Multiple merge bases/)
})

test('large histories and file lists keep accurate totals, and oversized patches return a notice', async (t) => {
  const { git, write, commit, select, compare, patch } = checkout(t)
  write('big', 'x'.repeat(512 * 1024))
  for (let i = 0; i < 601; i++) write('file-' + i, 'same')
  let head = commit('many files')
  const tree = git('rev-parse', 'HEAD^{tree}')
  for (let i = 1; i <= 50; i++) head = git('commit-tree', tree, '-p', head, '-m', 'step ' + i)
  git('update-ref', 'refs/heads/topic', head)
  const pin = await select()
  const result = await compare(pin)
  assert.equal(result.ahead, 51)
  assert.equal(result.commits.length, 50)
  assert.deepEqual(result.commits[0], { oid: head, subject: 'step 50' })
  assert.equal(result.commits.at(-1)?.subject, 'step 1')
  assert.equal(result.files.length, 600)
  assert.equal(result.omitted, 2)
  const large = await patch(pin, result.files.find((file) => file.path === 'big')!.id)
  assert.equal(large.patch, '')
  assert.match(large.notice!, /512 KB/)
})

test('untracked and staged attributes cannot reinterpret committed text as binary', async (t) => {
  const { dir, write, git, commit, select, compare, patch } = checkout(t)
  write('tracked', 'changed\n')
  commit('change tracked')
  const pin = await select()
  const initial = await compare(pin)
  const file = initial.files[0]
  assert.deepEqual([file.additions, file.deletions, file.binary], [1, 1, false])
  const preview = await patch(pin, file.id)
  assert.match(preview.patch, /\+changed/)
  write('.gitattributes', 'tracked -diff\n')
  assert.deepEqual(await patch(pin, file.id), preview)
  assert.deepEqual(await compare(pin), initial)
  git('add', '.gitattributes')
  rmSync(join(dir, '.gitattributes'))
  assert.deepEqual(await compare(pin), initial)
  assert.deepEqual(await patch(pin, file.id), preview)
})

test('committed binary attributes win over dirty text attributes', async (t) => {
  const { write, commit, select, compare, patch } = checkout(t)
  write('tracked', 'changed\n')
  write('.gitattributes', 'tracked -diff\n')
  commit('committed binary policy')
  write('.gitattributes', 'tracked diff\n')
  const pin = await select()
  const file = (await compare(pin)).files.find((f) => f.path === 'tracked')!
  assert.equal(file.binary, true)
  const preview = await patch(pin, file.id)
  assert.equal(preview.patch, '')
  assert.match(preview.notice!, /Binary/)
})

test('local attribute configuration and replacement objects cannot change pinned content', async (t) => {
  const { dir, git, write, commit, select, compare, patch, ancestor } = checkout(t)
  write('tracked', 'changed\n')
  commit('committed text')
  const pin = await select()
  const original = await compare(pin)
  const id = original.files[0].id
  const preview = await patch(pin, id)
  write('local.attributes', 'tracked -diff\n')
  git('config', 'core.attributesFile', join(dir, 'local.attributes'))
  git('replace', pin.head, ancestor)
  assert.deepEqual(await compare(pin), original)
  assert.deepEqual(await patch(pin, id), preview)
  write('.git/info/attributes', 'tracked -diff\n')
  await assert.rejects(compare(pin), /info\/attributes/)
  await assert.rejects(patch(pin, id), /info\/attributes/)
})
