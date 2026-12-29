import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { repairReview } from '../server/repairChanges.ts'
import { prepareRepairPatch } from '../server/repairPatch.ts'

function fixture(t: TestContext, format = 'sha1') {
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
  git('init', '--object-format=' + format, '-b', 'repair/local')
  write('tracked', 'original\n')
  write('removed', 'gone\n')
  write('.gitignore', 'ignored\n')
  write('script', 'run\n')
  write('file "quoted"', 'base\n')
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

  const read = (ids: string[] = []) => repairReview(cwd, repair, () => {}, ids)
  const snapshot = () => ({
    index: readFileSync(join(cwd, '.git/index')),
    objects: readdirSync(join(cwd, '.git/objects'), { recursive: true, encoding: 'utf8' })
      .sort()
      .map((name) => [name, statSync(join(cwd, '.git/objects', name), { bigint: true }).mtimeNs]),
    head: git('rev-parse', 'HEAD'),
    dirty: git('--no-optional-locks', 'status', '--porcelain', '-z'),
  })
  return { cwd, head, read, git, write, snapshot, repair }
}
test('approved tracked and selected additions replay together without writing source blobs or index', async (t) => {
  const { cwd, head, git, write, read, snapshot } = fixture(t)
  write('tracked', 'staged\n')
  git('add', 'tracked')
  write('tracked', 'final\n')
  write('file "quoted"', 'updated')
  rmSync(join(cwd, 'removed'))
  chmodSync(join(cwd, 'script'), 0o755)
  write('empty file', '')
  write('ß "name".ts', 'export const π = 3')
  write('omit', 'unselected')
  writeFileSync(join(cwd, 'binary'), Buffer.from([0, 255]))
  git('add', 'binary')
  const first = await read()
  const selected = first.untracked.filter((f) => f.path !== 'omit').map((f) => f.id)
  const review = await read(selected)
  assert.equal(review.omitted, 1)
  assert.equal(review.additions.length, 2)
  assert.equal(review.files.length, 4)
  const before = snapshot()
  const result = await prepareRepairPatch(cwd, head, review)
  assert.deepEqual(snapshot(), before)
  assert.equal(git('show', ':tracked'), 'staged')
  assert.equal(readFileSync(join(cwd, 'tracked'), 'utf8'), 'final\n')
  assert.deepEqual(result.paths, [
    'file "quoted"',
    'removed',
    'script',
    'tracked',
    'empty file',
    'ß "name".ts',
  ])
  assert.equal(result.patch, [...review.files, ...review.additions].map((f) => f.patch).join(''))
  assert.match(result.patch, /\+final/)
  assert.match(result.patch, /old mode 100644\nnew mode 100755/)
  assert.match(result.patch, /deleted file mode/)
  assert.match(result.patch, /No newline at end of file/)
  assert.match(result.patch, /\+export const π/)
  assert.doesNotMatch(result.patch, /staged|unselected|binary/)
})

test('empty, mismatched, extra, duplicate, non-text and nonregular changes reject', async (t) => {
  const { cwd, head, write, read, snapshot } = fixture(t)
  await assert.rejects(prepareRepairPatch(cwd, head, await read()))
  write('tracked', 'next\n')
  const review = await read()
  const file = review.files[0]
  const before = snapshot()
  for (const files of [
    [{ ...file, path: 'other' }],
    [{ ...file, patch: file.patch.replace('+next', '+tampered') }],
    [{ ...file, patch: file.patch.replace('+next', '+\0') }],
    [{ ...file, patch: file.patch + 'diff --git a/hidden b/hidden\nnew file mode 100644\n' }],
    [file, file],
    [
      {
        path: 'link',
        patch:
          'diff --git a/link b/link\nnew file mode 120000\n--- /dev/null\n+++ b/link\n@@ -0,0 +1 @@\n+destination\n',
      },
    ],
  ]) {
    await assert.rejects(prepareRepairPatch(cwd, head, { ...review, files }))
  }
  assert.deepEqual(snapshot(), before)
})

test('a different commit with an identical tree still invalidates the review', async (t) => {
  const { cwd, head, git, write, read } = fixture(t)
  write('tracked', 'changed')
  const review = await read()
  git('commit', '--allow-empty', '-m', 'advance')
  await assert.rejects(prepareRepairPatch(cwd, head, review), /HEAD/)
})

test('SHA-256 staged addition and selected empty file replay against the exact format', async (t) => {
  const { cwd, head, git, write, read, snapshot } = fixture(t, 'sha256')
  write('staged new', 'content')
  git('add', 'staged new')
  write('empty', '')
  const review = await read((await read()).untracked.map((f) => f.id))
  const before = snapshot()
  assert.deepEqual((await prepareRepairPatch(cwd, head, review)).paths, ['staged new', 'empty'])
  assert.deepEqual(snapshot(), before)
  await assert.rejects(prepareRepairPatch(cwd, head, { ...review, untracked: [] }))
})

test('linked repair uses the common object store strictly as a base and ignores replacement refs', async (t) => {
  const { cwd, head, repair, write, git, snapshot } = fixture(t)
  const child = join(cwd, 'isolated')
  git('worktree', 'add', '-b', 'repair/child', child, head)
  write('tracked', 'other base')
  git('commit', '-am', 'other')
  git('replace', head, git('rev-parse', 'HEAD'))
  write('isolated/tracked', 'child')
  const review = await repairReview(child, { ...repair, branch: 'repair/child' }, () => {}, [])
  const before = snapshot()
  const result = await prepareRepairPatch(child, head, review)
  assert.match(result.patch, /-original\n\+child/)
  assert.deepEqual(snapshot(), before)
})
