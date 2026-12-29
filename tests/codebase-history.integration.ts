import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  chmodSync,
  renameSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  unlinkSync,
  symlinkSync,
  existsSync,
} from 'node:fs'
import { codebase } from '../server/codebase.ts'
import { historyFlow, commitBrief } from '../src/workspace/codebaseHistoryFlow.ts'

function repo(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'factory-history-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=dev@example.invalid',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      {
        cwd: root,
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      },
    )
      .toString()
      .trim()
  git('init', '-q', '-b', 'main')
  function commit(title: string) {
    git('add', '--all')
    git('commit', '-qm', title)
    return git('rev-parse', 'HEAD')
  }
  const write = (path: string, text: string) => writeFileSync(join(root, path), text)
  const read = codebase(root)
  async function index(path: string) {
    const result = await read({})
    assert('files' in result)
    return { history: true, id: result.files.find((f) => f.path === path)!.id }
  }
  return { root, read, git, commit, write, index }
}
test('literal tracked path returns only its first-parent history, current HEAD and plain blobs', async (t) => {
  const { root, read, git, commit, write, index } = repo(t)
  const name = '- *.ts'
  write(name, 'initial\n')
  write('- other.ts', 'other')
  const initial = commit('start')
  write('- other.ts', 'other changed')
  const unrelated = commit('unrelated')
  write(name, 'after\n')
  const head = commit('fix')
  write(name, 'working tree edits')
  write('.git/hooks/post-index-change', '#!/bin/sh\ntouch unsafe\n')
  chmodSync(join(root, '.git/hooks/post-index-change'), 0o755)
  git('config', 'diff.bad.textconv', 'touch unsafe')
  write('.gitattributes', '*.ts diff=bad')
  const query = await index(name)
  const list = await read(query)
  assert('commits' in list)
  assert.deepEqual(
    list.commits.map((c) => c.subject),
    ['fix', 'start'],
  )
  const inspect = (hash: string) => read({ ...query, selection: { head, hash } })
  assert.deepEqual(await inspect(head), {
    hash: head,
    parent: unrelated,
    before: 'initial\n',
    after: 'after\n',
  })
  assert.deepEqual(await inspect(initial), {
    hash: initial,
    parent: null,
    before: null,
    after: 'initial\n',
  })
  await assert.rejects(inspect(unrelated), /changed/)
  await assert.rejects(inspect('--all'))
  await assert.rejects(read({ ...query, path: '../private.ts' }))
  assert.equal(existsSync(join(root, 'unsafe')), false)
  commit('advance')
  await assert.rejects(inspect(head), /changed/)
  git('rm', '--cached', '--', name)
  await assert.rejects(read(query), /changed/)
})
test('unborn branches, linked and large historic files never expose unsupported content', async (t) => {
  const { root, git, write, commit, index, read } = repo(t)
  write('a.ts', 'ok')
  git('add', 'a.ts')
  const query = await index('a.ts')
  assert.deepEqual(await read(query), { head: null, commits: [], limited: false })
  write('a.ts', 'x'.repeat(192 * 1024 + 1))
  const large = commit('oversize')
  write('a.ts', 'binary\0text')
  const binary = commit('binary')
  unlinkSync(join(root, 'a.ts'))
  symlinkSync('a.md', join(root, 'a.ts'))
  const linked = commit('symlink')
  unlinkSync(join(root, 'a.ts'))
  write('a.ts', 'ok')
  const head = commit('text')
  for (const hash of [large, binary, linked, head])
    await assert.rejects(read({ ...query, selection: { hash, head } }), /regular|Binary/)
  unlinkSync(join(root, 'a.ts'))
  symlinkSync('a.md', join(root, 'a.ts'))
  await assert.rejects(read(query))
})
test('history bounds the list and rejects old commits beyond the offered window', async (t) => {
  const { write, read, index, commit } = repo(t)
  const ids = []
  for (let i = 0; i < 21; i++) {
    write('a.ts', String(i))
    ids.push(commit('change ' + i))
  }
  const query = await index('a.ts')
  const list = await read(query)
  assert('commits' in list)
  assert.equal(list.commits.length, 20)
  assert.equal(list.limited, true)
  await assert.rejects(read({ ...query, selection: { head: list.head, hash: ids[0] } }), /changed/)
})
test('closing or backing out invalidates late comparisons and commit references are bounded', () => {
  const first = historyFlow({ phase: 'closed' }, { type: 'open' })
  const hash = 'a'.repeat(40)
  const list = historyFlow(first, {
    type: 'listed',
    request: first,
    list: {
      head: hash,
      limited: false,
      commits: [{ hash, author: 'A', date: '', subject: 'ignored' }],
    },
  })
  assert.equal(historyFlow(list, { type: 'select', hash: 'other' }), list)
  const loading = historyFlow(list, { type: 'select', hash })
  for (const type of ['back', 'close'] as const) {
    const next = historyFlow(loading, { type })
    assert.equal(
      historyFlow(next, {
        type: 'compared',
        request: loading,
        diff: { hash, parent: null, before: null, after: 'ok' },
      }),
      next,
    )
  }
  const pin = commitBrief('a.ts', hash, 'Check this', [])!
  assert.deepEqual(commitBrief('a.ts', hash, pin.text, pin.locations), pin)
  assert.equal(commitBrief('a.ts', hash, 'x'.repeat(3600), []), undefined)
  assert.equal(commitBrief('a.ts', hash, '', Array(12).fill('b.ts')), undefined)
})

test('replacing .git in place invalidates the source index and old history requests', async (t) => {
  const { root, write, commit, index, git, read } = repo(t)
  write('one.ts', 'original')
  const head = commit('original')
  const query = await index('one.ts')
  renameSync(join(root, '.git'), join(root, '.old-repository'))
  git('init', '-q', '-b', 'main')
  git('add', 'one.ts')
  await assert.rejects(read(query), /checkout changed/)
  await assert.rejects(read({ ...query, selection: { head, hash: head } }), /checkout changed/)
  assert.deepEqual(await read(await index('one.ts')), { head: null, commits: [], limited: false })
})
