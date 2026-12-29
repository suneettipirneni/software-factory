import { test } from 'node:test'
import assert from 'node:assert/strict'
import { repairPatches } from '../src/transcript/repairPatches.ts'
import { identifyPatches, patchIndex, belongsTo } from '../src/transcript/patchIndex.ts'
const diff = (text: string) => ({ kind: 'diff' as const, text, detail: 'one', origin: 'Builder' })
const current = { files: [{ path: 'src/discount.mjs', patch: 'two' }], omitted: 0 }
test('current and recorded patches are revisions of one file with distinct thread identities', async () => {
  const entries = [diff('/fix/src/discount.mjs')]
  const result = repairPatches(entries, '/fix', 'head', current)
  assert.equal(entries[0].text, '/fix/src/discount.mjs')
  assert.equal(entries.length, 1)
  const [first, last] = await identifyPatches(patchIndex(result))
  assert.equal(first.treePath, 'src/discount.mjs')
  assert.equal(first.treePath, last.treePath)
  assert.equal(last.index, 1)
  assert.equal(first.total, 2)
  assert.notEqual(first.id, last.id)
  const note = {
    id: 'n',
    path: last.entry.text,
    index: 1,
    patchId: last.id,
    body: 'Here',
    resolved: false,
  }
  assert.equal(belongsTo(note, last), true)
  assert.equal(belongsTo(note, first), false)
  const updated = repairPatches(entries, '/fix', 'head', {
    ...current,
    files: [{ ...current.files[0], patch: 'other' }],
  })
  assert.equal(belongsTo(note, (await identifyPatches(patchIndex(updated)))[1]), false)
})
test('the checkout prefix matches on path boundaries and skips traversal and non-patch text', () => {
  const paths = ['/fix-2/a', '/fix/../b', '/fix//a', '/other/a', './x']
  assert.deepEqual(
    repairPatches(paths.map(diff), '/fix', 'head').map((e) => e.text),
    paths,
  )
  assert.equal(repairPatches([{ kind: 'user', text: '/fix/a' }], '/fix', 'head')[0].text, '/fix/a')
  assert.equal(repairPatches([diff('C:\\fix\\src\\a')], 'C:\\fix', 'head')[0].text, 'src/a')
})

test('selected new file shares a Pierre path with the recorded edit without inheriting its review', async () => {
  const entries = [diff('/fix/docs/readme.md')]
  const additions = [{ id: 'new', path: 'docs/readme.md', patch: 'one' }]
  const preview = repairPatches(entries, '/fix', 'head', { ...current, additions })
  const [first, , last] = await identifyPatches(patchIndex(preview))
  assert.equal(first.treePath, last.treePath)
  assert.notEqual(first.id, last.id)
  assert.equal(last.index, 1)
  assert.match(last.entry.origin!, /new file included/)
  assert.equal(entries.length, 1)
  const [reset] = await identifyPatches(patchIndex(repairPatches(entries, '/fix', 'head', current)))
  assert.equal(reset.id, first.id)
  assert.equal(reset.total, 1)
})
