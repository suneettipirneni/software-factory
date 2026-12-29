import assert from 'node:assert/strict'
import test from 'node:test'
import { getSingularPatch, parseDiffFromFile } from '@pierre/diffs'
import type { PatchNote } from '../src/tasks/types.ts'
import { threadJump, threadMarkers, wantedThread } from '../src/transcript/diffThreads.ts'

const path = 'src/账.ts'
const file = getSingularPatch(
  '--- a/x.ts\n+++ b/x.ts\n@@ -32,2 +32,2 @@\n-ab\n-cd\n+ef\n+gh\n@@ -50 +50 @@\n-xx\n+yy\n',
)
const note: PatchNote = {
  id: 'one',
  path,
  index: 1,
  patchId: 'revision',
  line: { start: 32, end: 33, side: 'deletions' },
  body: 'Keep this guard',
  resolved: false,
}

test('same-line markers share one slot per side, preserving individual threads and selected ranges', () => {
  const markers = threadMarkers(file, path, [
    note,
    { ...note, id: 'two', resolved: true, line: { start: 33, end: 32, side: 'deletions' } },
    { ...note, id: 'three', line: { start: 32, end: 33 } },
    { ...note, id: 'four', line: { start: 32, end: 33, side: 'deletions', endSide: 'additions' } },
  ])
  assert.deepEqual(
    markers.map((a) => [a.side, a.lineNumber, a.metadata.map((n) => n.id)]),
    [
      ['deletions', 33, ['one', 'two']],
      ['additions', 33, ['three', 'four']],
    ],
  )
  assert.deepEqual(markers[0].metadata[0].line, markers[0].metadata[1].line)
  assert.equal(wantedThread(markers, note)?.body, note.body)
  for (const stale of [{ index: 2 }, { patchId: 'other' }, { path: 'foreign' }, { id: 'old' }])
    assert.equal(wantedThread(markers, { ...note, ...stale }), undefined)
})

test('file comments, other files and partial patch gaps never acquire a line marker', () => {
  assert.deepEqual(
    threadMarkers(file, path, [
      { ...note, line: undefined },
      { ...note, path: 'elsewhere.ts' },
      { ...note, line: { start: 0, end: 32 } },
      { ...note, line: { start: 31, end: 32 } },
      { ...note, line: { start: 32, end: 40 } },
      { ...note, line: { start: 50, end: 51 } },
    ]),
    [],
  )
})

test('edit fragments can anchor old lines absent from the new file', () => {
  const fragment = parseDiffFromFile(
    { name: path, contents: 'a\nb\n' },
    { name: path, contents: 'a\n' },
  )
  const line = { start: 2, end: 2 }
  const markers = threadMarkers(fragment, path, [
    { ...note, line: { ...line, side: 'deletions' } },
    { ...note, id: 'other', line },
  ])
  assert.deepEqual(
    markers.map((m) => [m.side, m.lineNumber]),
    [['deletions', 2]],
  )
})

test('a pending jump is superseded and late paints cannot steal focus after a fallback or manual selection', () => {
  const frames: FrameRequestCallback[] = []
  const jump = threadJump({
    request: (callback) => frames.push(callback),
    cancel: () => {},
  })
  const calls: string[] = []
  const enqueue = (key: string) =>
    jump.schedule(key, () => {
      calls.push(key)
      return key !== 'hidden'
    })
  enqueue('stale')
  enqueue('current')
  enqueue('current')
  frames[0](0)
  frames[1](0)
  enqueue('current')
  enqueue('hidden')
  frames[2](0)
  enqueue('hidden')
  enqueue('user')
  jump.cancel()
  frames[3](0)
  enqueue('user')
  jump.reset()
  enqueue('current')
  frames[4](0)
  assert.equal(frames.length, 5)
  assert.deepEqual(calls, ['current', 'hidden', 'current'])
})
