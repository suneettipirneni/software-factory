import assert from 'node:assert/strict'
import test from 'node:test'
import { ciChoice, ciOverlap } from '../src/workspace/ciOverlap.ts'
import type { CiWork } from '../src/workspace/ciWork.ts'

const idle = { phase: 'idle' } as const
function work(id: number, jobs: number[], kind: CiWork['kind'] = 'investigation'): CiWork {
  return {
    task: {
      id,
      source: 'Codex',
      agent: 'Codex',
      job: 'job-' + id,
      repo: 'local/app',
      title: 'Investigate CI',
      branch: 'dev',
      stage: 'Testing',
      outcome: 'running',
      seconds: 1,
      entries: [],
    },
    jobs,
    kind,
    attempt: 2,
    head: 'a'.repeat(40),
    current: true,
  }
}

test('current work includes discussions and investigations of any outcome and partitions selected jobs only', () => {
  const investigation = work(1, [2, 3])
  const discussion = work(2, [2, 4, 8], 'discussion')
  const previous = { ...work(3, [1]), attempt: 1, current: false }
  const unrelated = work(4, [6])
  for (const outcome of [
    'stopped',
    'failed',
    'interrupted',
    'completed',
    'running',
    undefined,
  ] as const) {
    discussion.task.outcome = outcome
    const result = ciOverlap([previous, investigation, discussion, unrelated], [4, 1, 2, 9])
    assert.deepEqual(result.rows, [investigation, discussion])
    assert.deepEqual(result.matched, [4, 2])
    assert.deepEqual(result.remaining, [1, 9])
  }
})

test('scope ignores display order, unrelated activity and streaming updates without mutating input', () => {
  const a = work(1, [8, 4])
  const b = work(2, [2], 'discussion')
  const selected = [4, 2, 8]
  const before = ciOverlap([a, b], selected)
  const changed = {
    ...a,
    jobs: [4, 8],
    task: {
      ...a.task,
      seconds: 900,
      lastEvent: 42,
      entries: [{ kind: 'assistant' as const, text: 'streaming private text', streaming: true }],
    },
  }
  const after = ciOverlap([b, work(7, [9]), changed], selected.toReversed())
  assert.equal(after.scope, before.scope)
  assert.doesNotMatch(after.scope, /streaming private text/)
  assert.deepEqual(selected, [4, 2, 8])
  assert.deepEqual(a.jobs, [8, 4])
  assert.deepEqual(before.rows, [a, b])
})

test('identity, associations and lifecycle changes invalidate both pending decisions', () => {
  const a = work(1, [1, 2])
  const b = work(2, [3], 'discussion')
  const selected = [1, 2, 3, 4]
  const before = ciOverlap([a, b], selected)
  const choice = ciChoice(idle, 'request', before, selected)
  assert.equal(choice.phase, 'confirming')
  const edits: CiWork[] = [
    { ...a, current: false },
    { ...a, attempt: 4 },
    { ...a, head: 'b'.repeat(40) },
    { ...a, kind: 'discussion' },
    { ...a, jobs: [1, 2, 3] },
    { ...a, jobs: [1, 2, 7] },
    ...[
      { id: 3 },
      { job: 'other' },
      { repo: 'other' },
      { stage: 'Done' as const },
      { outcome: 'failed' as const },
      { decision: 'Approved' },
      { paused: true },
      { goal: 'new' },
    ].map((change) => ({ ...a, task: { ...a.task, ...change } })),
  ]
  for (const updated of [
    ...edits.map((row) => [row, b]),
    [b],
    [a, b, work(3, [1])],
    [work(1, [3]), work(2, [1, 2], 'discussion')],
  ]) {
    const next = ciOverlap(updated, selected)
    assert.notEqual(next.scope, before.scope)
    for (const event of ['all', 'remaining'] as const)
      assert.deepEqual(ciChoice(choice, event, next, selected), idle)
  }
  assert.deepEqual(ciChoice(choice, 'all', before, [1, 2, 3]), idle)
  assert.deepEqual(ciChoice(choice, 'remaining', ciOverlap([a, b], [1, 3]), [1, 3]), idle)
  a.task.outcome = 'completed'
  assert.deepEqual(ciChoice(choice, 'all', before, selected), idle)
})

test('matching confirmation allows all or only remaining, with scope pinned to what gets verified', () => {
  const rows = [work(1, [2]), work(2, [3], 'discussion')]
  const selected = [4, 2, 1, 3]
  const overlap = ciOverlap(rows, selected)
  const choice = ciChoice(idle, 'request', overlap, selected)
  assert.equal(choice.phase, 'confirming')
  assert.equal(choice.scope, overlap.scope)
  assert.deepEqual(ciChoice(choice, 'request', overlap, selected), choice)
  assert.deepEqual(ciChoice(choice, 'cancel', overlap, selected), idle)
  assert.deepEqual(ciChoice(choice, 'all', overlap, selected), {
    phase: 'verify',
    ids: selected,
    scope: overlap.scope,
  })
  const remaining = ciChoice(choice, 'remaining', overlap, selected)
  assert.equal(remaining.phase, 'verify')
  assert.deepEqual(remaining.ids, [4, 1])
  assert.equal(remaining.scope, ciOverlap(rows, [4, 1]).scope)
  assert.notEqual(remaining.scope, overlap.scope)
  assert.notEqual(remaining.scope, ciOverlap([...rows, work(3, [1])], remaining.ids).scope)
  assert.equal(remaining.scope, ciOverlap([...rows, work(3, [2])], remaining.ids).scope)
})

test('no overlap verifies directly and invalid or unsolicited actions never verify', () => {
  const rows = [work(1, [3])]
  const selected = [1, 2]
  const overlap = ciOverlap(rows, selected)
  assert.deepEqual(ciChoice(idle, 'request', overlap, selected), {
    phase: 'verify',
    ids: selected,
    scope: overlap.scope,
  })
  for (const event of ['all', 'remaining', 'cancel'] as const)
    assert.deepEqual(ciChoice(idle, event, overlap, selected), idle)
  const full = ciOverlap(rows, [3])
  const choice = ciChoice(idle, 'request', full, [3])
  assert.equal(choice.phase, 'confirming')
  assert.deepEqual(ciChoice(choice, 'remaining', full, [3]), idle)
  for (const ids of [
    [],
    [1, 1],
    [0],
    [-2],
    [1.5],
    [NaN],
    [Infinity],
    [2 ** 53],
    [1, 2, 3, 4, 5, 6, 7],
  ]) {
    const invalid = ciOverlap(rows, ids)
    assert.deepEqual(ciChoice(idle, 'request', invalid, ids), idle)
  }
})
