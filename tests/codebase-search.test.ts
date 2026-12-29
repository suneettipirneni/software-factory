import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  unlinkSync,
  linkSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codebase } from '../server/codebase.ts'
import { searchSource } from '../server/codebaseSearch.ts'
import { initialSearch, searchFlow } from '../src/workspace/codebaseSearchFlow.ts'

const query = { text: 'a.b', path: '', matchCase: false }
test('search matches literal lines in eligible previews and rejects stale locations', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-search-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (path: string, text: string) => writeFileSync(join(root, path), text)
  mkdirSync(join(root, 'src'))
  write('src/app.ts', 'header\r\nA.B a.b\naxb\n' + '.'.repeat(400) + 'a.b')
  write('other.md', 'a.b')
  write('credentials.ts', 'a.b')
  write('.hidden.ts', 'a.b')
  write('binary.ts', 'a.b\0')
  write('big.ts', 'a.b'.repeat(70000))
  write('linked.ts', 'a.b')
  write('hard.ts', 'a.b')
  linkSync(join(root, 'hard.ts'), join(root, '.private'))
  const read = codebase(root)
  await assert.rejects(read({ search: query }), /Refresh/)
  await read({})
  unlinkSync(join(root, 'linked.ts'))
  symlinkSync(join(root, 'credentials.ts'), join(root, 'linked.ts'))
  const res = await read({ search: query })
  assert('groups' in res)
  assert.deepEqual(
    res.groups.map((g) => g.path),
    ['other.md', 'src/app.ts'],
  )
  assert.deepEqual(
    res.groups[1].hits.map((h) => h.line),
    [2, 4],
  )
  assert.ok(res.groups[1].hits[1].before.length <= 57)
  assert.match(res.reasons.join(' '), /4 skipped/)
  const filtered = await read({ search: { ...query, matchCase: true, path: 'SRC/' } })
  assert('groups' in filtered)
  const [{ id, revision, hits }] = filtered.groups
  assert.equal(filtered.groups.length, 1)
  assert.equal(hits[0].match, 'a.b')
  assert.equal(hits[0].before, 'A.B ')
  assert('contents' in (await read({ id, revision })))
  write('src/app.ts', 'new')
  await assert.rejects(read({ id, revision }), /changed/)
  for (const text of ['', ' ', 'a\nb', 'x'.repeat(161)])
    await assert.rejects(read({ search: { ...query, text } }))
  await assert.rejects(read({ id, search: query }))
})
test('partial results explain index, matching line and byte limits', async () => {
  const files = Array.from({ length: 100 }, (_, i) => ({ id: String(i), path: i + '.ts' }))
  const index = { files, tracked: true, commands: [], limited: true }
  const many = await searchSource(index, query, async (name) => ({ name, contents: 'a.b\na.b' }))
  assert.equal(many.groups.length, 75)
  assert.match(many.reasons.join(' '), /partial.*150/)
  const large = 'x'.repeat(192 * 1024)
  const limited = await searchSource(index, query, async (name) => ({ name, contents: large }))
  assert.equal(limited.scanned, 85)
  assert.match(limited.reasons.join(' '), /16 MiB/)
})
test('edit, retry and cancel ignore late responses and duplicate submits', () => {
  const edit = searchFlow(initialSearch, { type: 'edit', change: query })
  const first = searchFlow(edit, { type: 'submit' })
  assert.equal(searchFlow(first, { type: 'submit' }), first)
  const fail = { type: 'failed', request: first, message: 'offline' } as const
  const failed = searchFlow(first, fail)
  assert.equal(failed.phase, 'failed')
  const retry = searchFlow(failed, { type: 'submit' })
  assert.equal(searchFlow(retry, fail), retry)
  const cancel = searchFlow(retry, { type: 'cancel' })
  const received = {
    type: 'received' as const,
    request: retry,
    result: { groups: [], scanned: 0, candidates: 0, reasons: [] },
  }
  assert.equal(searchFlow(cancel, received), cancel)
  assert.equal(searchFlow(retry, received).phase, 'results')
  assert.equal(
    searchFlow(searchFlow(retry, { type: 'edit', change: { path: 'new' } }), received).phase,
    'editing',
  )
})

import { sourceFlow, type SourceLoad } from '../src/workspace/codebaseSearchFlow.ts'
test('preview and index reject stale completions after retry', () => {
  const first: SourceLoad<string> = { phase: 'loading' }
  const failed = sourceFlow<string>(first, { type: 'failed', request: first, message: 'stale' })
  const next = sourceFlow(failed, { type: 'refresh' })
  assert.equal(sourceFlow(next, { type: 'loaded', request: first, data: 'old' }), next)
  const ready = sourceFlow(next, { type: 'loaded', request: next, data: 'current' })
  assert.deepEqual(ready, { phase: 'ready', data: 'current' })
  assert.equal(sourceFlow(ready, { type: 'failed', request: next, message: 'stale' }), ready)
})
