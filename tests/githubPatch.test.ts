import test from 'node:test'
import assert from 'node:assert/strict'
import { readPullPatch } from '../server/githubPatch.ts'
import { githubRequest } from '../server/github.ts'
import {
  fileTransition,
  initialFiles,
  matchesPatch,
  parseFiles,
  patchCoverage,
  patchDraft,
} from '../src/workspace/githubPatchFiles.ts'

const repo = 'org/web',
  pull = 9,
  head = 'a'.repeat(40),
  base = 'b'.repeat(40)
const info = {
  url: 'https://github.com/org/web/pull/9',
  number: pull,
  headRefOid: head,
  baseRefOid: base,
  changedFiles: 2,
}
const chunk = (path: string, body: string) =>
  [
    'diff --git a/' + path + ' b/' + path,
    '--- a/' + path,
    '+++ b/' + path,
    '@@ -1 +1 @@',
    '-old',
    '+' + body,
    '',
  ].join('\n')
const patch = chunk('a.txt', 'first-private') + chunk('b.txt', 'second-private')
function read(raw = patch, meta = info) {
  return readPullPatch(
    async (args) => (args[1] === 'diff' ? raw : JSON.stringify(meta)),
    repo,
    pull,
    head,
  )
}
test('read-only PR diff pins repo, base and head on both sides and identifies exact patch bytes', async () => {
  assert.ok(githubRequest.safeParse({ repo, pull, head }).success)
  assert.ok(!githubRequest.safeParse({ repo, pull, head, checks: 2 }).success)
  const calls: string[][] = []
  const first = await readPullPatch(
    async (args) => {
      calls.push(args)
      return args[1] === 'diff' ? patch : JSON.stringify(info)
    },
    repo,
    pull,
    head,
  )
  assert.deepEqual(
    calls.map((a) => a.slice(0, 5)),
    ['view', 'diff', 'view'].map((c) => ['pr', c, '9', '--repo', 'github.com/org/web']),
  )
  assert.equal(first.revision, (await read()).revision)
  assert.notEqual(first.revision, (await read(patch + ' ')).revision)
  assert.notEqual(first.revision, (await read(patch, { ...info, baseRefOid: head })).revision)
  for (const change of [
    { headRefOid: base },
    { baseRefOid: head },
    { number: 10 },
    { changedFiles: 3 },
    { url: info.url.replace('org', 'other') },
  ]) {
    let n = 0
    await assert.rejects(
      readPullPatch(
        async (args) =>
          args[1] === 'diff' ? patch : JSON.stringify(++n === 1 ? info : { ...info, ...change }),
        repo,
        pull,
        head,
      ),
      /revision changed/,
    )
  }
  await assert.rejects(
    readPullPatch(async () => '{', repo, pull, head),
    /verify/,
  )
})
test('paths include spaces, UTF-8 quoted headers, renames, deleted and binary files, ignoring hunk impersonation', () => {
  const raw =
    chunk('file one', '++ b/not-the-path') +
    [
      'diff --git a/b b/c',
      'similarity index 100%',
      'rename from b',
      'rename to c',
      'diff --git a/d b/d',
      'deleted file mode 100644',
      '--- a/d',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-remove',
      'diff --git a/e b/e',
      'Binary files a/e and b/e differ',
      'diff --git a/x b/x',
      '--- "a/\\303\\251.txt"',
      '+++ "b/\\303\\251.txt"',
      '@@ -1 +1 @@',
      '-x',
      '+y',
      'diff --git a/unparsed b/unknown',
      '',
    ].join('\n')
  const { files, omitted } = parseFiles(raw)
  assert.deepEqual(
    files.map((f) => [f.path, f.kind]),
    [
      ['file one', 'Modified'],
      ['c', 'Renamed'],
      ['d', 'Deleted'],
      ['e', 'Binary'],
      ['é.txt', 'Modified'],
    ],
  )
  assert.equal(files[1].previous, 'b')
  assert.equal(omitted, 1)
  const many = parseFiles(Array.from({ length: 303 }, (_, i) => chunk('n' + i, 'ok')).join(''))
  assert.equal(many.files.length, 300)
  assert.equal(many.omitted, 3)
})
test('draft excludes unselected content and rejects mixed identity, changed bytes and stale selections', async () => {
  const data = await read()
  assert.equal(matchesPatch(data, repo, pull, head), true)
  const draft = patchDraft(data, data, ['b.txt'])
  assert.equal(draft.profile, 'Reviewer')
  for (const part of [info.url, head, base, data.revision, 'b.txt', 'second-private'])
    assert.ok(draft.instructions?.includes(part))
  assert.doesNotMatch(draft.instructions!, /first-private|a\.txt/)
  for (const change of [
    { repo: 'other/web' },
    { pull: 1 },
    { head: base },
    { base: head },
    { revision: 'c'.repeat(64) },
    { patch: patch + 'x' },
    { total: 3 },
  ]) {
    assert.throws(() => patchDraft(data, { ...data, ...change }, ['b.txt']), /revision changed/)
  }
  for (const ids of [[], ['missing'], ['a.txt', 'a.txt']])
    assert.throws(() => patchDraft(data, data, ids))
  const long = await read(chunk('a.txt', 'x'.repeat(20000)) + chunk('b.txt', 'second-private'), {
    ...info,
    changedFiles: 3,
  })
  const text = patchDraft(long, long, ['a.txt', 'b.txt']).instructions!
  assert.equal(
    patchCoverage(parseFiles(long.patch).files, ['a.txt']),
    'Draft covers 1 of 2 loaded files · 1 truncated',
  )
  assert.ok(text.length <= 15000)
  assert.match(text, /Partial file coverage/)
  assert.match(text, /Excerpt truncated/)
  assert.match(text, /second-private/)
})
test('view marks restore only valid indices, selection is bounded, stale and canceled verification cannot commit', () => {
  const paths = Array.from({ length: 10 }, (_, i) => 'f' + i)
  const initial = initialFiles(paths, [2, -1, 99, '3', 2])
  assert.deepEqual(initial.viewed, ['f2'])
  assert.equal(fileTransition(initial, { type: 'verify' }), initial)
  assert.equal(fileTransition(initial, { type: 'toggle', path: 'missing' }), initial)
  const viewed = fileTransition(initial, { type: 'viewed', path: 'f1' })
  assert.deepEqual(viewed.viewed, ['f2', 'f1'])
  let chosen = viewed
  for (const path of paths) chosen = fileTransition(chosen, { type: 'toggle', path })
  assert.equal(chosen.selected.length, 8)
  const pending = fileTransition(chosen, { type: 'verify' })
  assert.equal(pending.phase, 'checking')
  assert.equal(fileTransition(pending, { type: 'clear' }), pending)
  assert.equal(fileTransition(pending, { type: 'verify' }), pending)
  const cancelled = fileTransition(pending, { type: 'cancel' })
  assert.equal(fileTransition(cancelled, { type: 'verified', request: pending }), cancelled)
  const retry = fileTransition(cancelled, { type: 'verify' })
  assert.equal(fileTransition(retry, { type: 'stale', request: pending }), retry)
  const error = fileTransition(retry, { type: 'error', request: retry, message: 'denied' })
  assert.equal(error.phase, 'error')
  const checking = fileTransition(error, { type: 'verify' })
  assert.deepEqual(fileTransition(checking, { type: 'verified', request: checking }), chosen)
  const stale = fileTransition(checking, { type: 'stale', request: checking })
  assert.equal(stale.phase, 'stale')
  assert.deepEqual(stale.selected, [])
  assert.equal(fileTransition(stale, { type: 'verify' }), stale)
})
