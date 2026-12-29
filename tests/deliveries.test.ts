import test from 'node:test'
import assert from 'node:assert/strict'
import { validateGraph, assertReady, blockers } from '../shared/deliveries.ts'
import { stateChange } from '../shared/contracts.ts'
import { openStore } from '../server/storage.ts'
import { outdated, reviewDraft } from '../src/transcript/threads.ts'
import { withHandoff } from '../src/workspace/handoff.ts'
import type { Task, PatchNote } from '../src/tasks/types.ts'

function job(id: number, requires: number[] = []): Task {
  return {
    id,
    requires,
    title: 'Package ' + id,
    branch: 'main',
    repo: 'dev',
    report: 'one',
    source: 'Local',
    stage: 'Queued',
    agent: 'Codex',
    entries: [{ kind: 'user', text: 'Private prompt' }],
    seconds: 0,
  }
}
const accepted: Task = {
  ...job(1),
  stage: 'Done',
  decision: 'Approved',
  source: 'Codex',
  outcome: 'completed',
  evidence: '16 tests passed',
  acceptance: [{ text: 'verified', done: true }],
}
test('delivery validation handles forward links, cycles, missing prerequisites and duplicate IDs', () => {
  validateGraph([job(3, [1, 2]), job(1, [2]), job(2)])
  assert.throws(() => validateGraph([job(1, [2]), job(2, [3]), job(3, [1])]), /Circular/)
  assert.throws(() => validateGraph([job(1, [1])]), /Circular/)
  assert.throws(() => validateGraph([job(1, [3])]), /Include/)
  assert.throws(() => validateGraph([job(1), job(1)]), /Duplicate/)
})
test('SQLite preflight requires explicit approval including ancestors and rejects stale requests', () => {
  const db = openStore('.', ':memory:')
  try {
    const queued = { ...job(3, [2]), dispatchId: crypto.randomUUID() }
    const middle = { ...accepted, id: 2, requires: [1] }
    function save(parent: Task) {
      db.save(stateChange.parse({ key: 'tasks', value: [parent, middle, queued] }))
    }
    save(accepted)
    db.checkQueue(3, queued.dispatchId)
    assert.throws(() => db.checkQueue(3, crypto.randomUUID()), /Refresh/)
    assert.throws(() => save({ ...accepted, requires: [3] }), /Circular/)
    assert.throws(() => save({ ...accepted, repo: 'other' }), /same report/)
    for (const patch of [
      { decision: undefined },
      { stage: 'Review' as const },
      { evidence: '' },
      { acceptance: [] },
      { outcome: 'failed' as const },
      { source: 'Local' as const },
    ]) {
      save({ ...accepted, ...patch })
      assert.throws(() => db.checkQueue(3, queued.dispatchId), /SF-1/)
    }
    assert.throws(() => assertReady([middle], 2), /no longer queued/)
    assert.deepEqual(blockers(queued, [queued, middle]), [1])
  } finally {
    db.close()
  }
})
test('approved delivery handoffs carry bounded conclusions without copying prior prompts', () => {
  const draft = withHandoff('Preview', job(2, [1]), [accepted])
  assert.match(draft, /16 tests passed/)
  assert.doesNotMatch(draft, /Private prompt/)
  assert.equal(withHandoff('Preview', job(2, [1]), [job(1)]), 'Preview')
})
test('review replies remain with the original patch as a later version arrives', () => {
  const t = job(3)
  const note: PatchNote = {
    path: 'a.ts',
    body: 'Verify',
    index: 0,
    id: 'n',
    resolved: false,
    replies: [{ id: 'r', created: 5, body: 'Cover null' }],
  }
  t.comments = [note]
  t.entries.push(
    { kind: 'diff', text: 'a.ts', detail: '+1' },
    { kind: 'diff', text: 'b.ts', detail: '+1' },
  )
  assert.equal(outdated(t.entries, note), false)
  t.entries.push({ kind: 'diff', text: 'a.ts', detail: '+2' })
  assert.match(reviewDraft(t), /outdated patch/)
  assert.match(reviewDraft(t), /Cover null/)
  note.resolved = true
  assert.equal(reviewDraft(t), '')
})
