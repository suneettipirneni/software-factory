import assert from 'node:assert/strict'
import { test } from 'node:test'
import { patchIndex, identifyPatches, reviewProgress } from '../src/transcript/patchIndex.ts'
import type { Entry, PatchNote } from '../src/tasks/types.ts'

const entry = (text: string, detail = '+a', origin?: string): Entry => ({
  kind: 'diff',
  text,
  detail,
  origin,
})
const note: PatchNote = {
  path: 'src/a.ts',
  index: 0,
  body: 'explain this',
  resolved: false,
  id: 'a',
}

test('tree aliases and prefix collisions keep separate identities and raw revision ordinals', async () => {
  const patches = await identifyPatches(
    patchIndex([
      entry('src'),
      entry('/src/a.ts'),
      entry('src/a.ts'),
      entry('src\\a.ts'),
      entry('src/a.ts'),
      entry('./src/a.ts'),
      entry('src/a.ts (2)'),
    ]),
  )
  assert.equal(new Set(patches.map((p) => p.treePath)).size, 6)
  assert.equal(new Set(patches.map((p) => p.id)).size, 7)
  assert.notEqual(patches[0].treePath, 'src')
  assert.equal(patches[4].index, 1)
  assert.equal(patches[4].total, 2)
  assert.equal(patches[4].treePath, patches[2].treePath)
  const reader = reviewProgress(patches, [], [note])
  assert.equal(reader.locate(note), patches[2])
  assert.deepEqual(reader.filters['Open threads'], [patches[2]])
  assert.equal(reader.filters['Latest only'].includes(patches[2]), false)
  assert.equal(reader.locateCursor({ phase: 'thread', note }).target, patches[2])
})
test('marks and comments survive a replay but never move to a replacement or another Builder', async () => {
  const original = entry('src/a.ts', '+first', 'Builder 1')
  const [patch] = await identifyPatches(patchIndex([original]))
  const comment = { ...note, patchId: patch.id }
  const marks = reviewProgress([patch]).toggle(patch)
  for (const changed of [
    entry('src/a.ts', '+second', 'Builder 1'),
    entry('src/a.ts', '+first', 'Builder 2'),
  ]) {
    const sample = await identifyPatches(patchIndex([changed]))
    const replaced = reviewProgress(sample, marks, [comment])
    assert.equal(replaced.locate(comment), undefined)
    assert.equal(replaced.reviewed.length, 0)
  }
  const replay = await identifyPatches(
    patchIndex([original, entry('b'), entry('src/a.ts', '+later')]),
  )
  const progress = reviewProgress(replay, marks, [comment])
  assert.deepEqual(progress.reviewed, [replay[0]])
  assert.deepEqual(progress.filters.Unreviewed, replay.slice(1))
  assert.equal(progress.locateCursor({ phase: 'revision', id: replay[2].id! }).next, replay[1])
  assert.equal(progress.locate(comment), replay[0])
  assert.deepEqual(progress.toggle(replay[0]), [])
})
test('aborted indexing does not publish stale results', async () => {
  const cancel = new AbortController()
  cancel.abort()
  await assert.rejects(identifyPatches(patchIndex([entry('x')]), cancel.signal), {
    name: 'AbortError',
  })
})
