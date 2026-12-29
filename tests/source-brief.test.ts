import assert from 'node:assert/strict'
import test from 'node:test'
import { sourceTarget, prepareDiscussion } from '../src/team/sourceBrief.ts'
test('source links are resolved against current indexed files, including literal #L filenames', () => {
  const paths = new Set(['main.rs', 'x#L3'])
  assert.deepEqual(sourceTarget('main.rs#L5-L9', paths), {
    path: 'main.rs',
    range: { start: 5, end: 9 },
  })
  assert.deepEqual(sourceTarget('x#L3', paths), { path: 'x#L3' })
  for (const ref of [
    '../main.rs',
    'main.rs#L2-L1',
    'main.rs#L0',
    'main.rs#L123456789',
    'old.rs#L3',
  ])
    assert.equal(sourceTarget(ref, paths), undefined)
})
test('preserve prior discussion drafts, avoid duplicate source context and reject oversize handoffs', () => {
  const brief = {
    project: 'local/app',
    locations: ['src/file.ts#L17'],
    objective: 'Reproduce the crash',
  }
  const first = prepareDiscussion(brief, 'My context', [])
  assert.equal(first.phase, 'ready')
  assert.ok(first.body.startsWith('My context'))
  assert.deepEqual(prepareDiscussion(brief, first.body, first.locations), first)
  assert.equal(prepareDiscussion(brief, 'x'.repeat(9000), []).phase, 'full')
})
