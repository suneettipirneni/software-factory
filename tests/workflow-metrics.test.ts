import test from 'node:test'
import assert from 'node:assert/strict'
import { permitsVerification } from '../server/codex/verificationPass.ts'
import {
  comparison,
  frameMetrics,
  sampleFloor,
  summarizeRun,
  observeTurn,
  repairInstructions,
} from './workflow-metrics.ts'

test('frame samples distinguish slow intervals and backgrounding from a missing measurement', () => {
  assert.deepEqual(frameMetrics({ gaps: [], interruptions: 1 }), {
    phase: 'unobserved',
    interruptions: 1,
  })
  assert.deepEqual(
    frameMetrics({ gaps: [100, 220.9, ...Array(18).fill(16.66)], interruptions: 0 }),
    {
      phase: 'sampled',
      samples: 20,
      p50: 16.7,
      p95: 100,
      max: 220.9,
      over100ms: 1,
      interruptions: 0,
    },
  )
})
test('compare with the last attempt and clean baseline while excluding unrelated journals', () => {
  const run = (day: number, last: string) => ({
    id: 'run-' + day,
    ...summarizeRun(
      [
        '# Factory developer workflow • 2026-12-0' + day + 'T12:00:00.000Z',
        '3s · [Testing](screenshot.png)',
        '5s · 04-builder · 20 distinct text lengths, peak 88 animated spans, 24 worker positions.',
        '15s · ' + last,
      ].join('\n'),
    )!,
  })
  assert.equal(summarizeRun('# Other workflow'), undefined)
  const active = run(3, 'Testing')
  assert.equal(active.phase, 'incomplete')
  const past = run(1, 'Workflow complete.')
  const failed = run(2, 'FAILED · do not copy this detail')
  const table = comparison(active, [past, failed, run(4, 'Workflow complete.')])
  assert.match(table, /run-3[\s\S]*run-2[\s\S]*run-1/)
  assert.doesNotMatch(table, /run-4|do not copy/)
  assert.match(table, /failed \| 15 \| 1 \| 20 \/ 88 \/ 24/)
  assert.equal(
    comparison(active, [past])
      .split('\n')
      .filter((l) => l.startsWith('| [run-')).length,
    2,
  )
})

test('floor gets time to animate a transition, but cannot finish on a stale stage', () => {
  const start = sampleFloor({ phase: 'matched' }, 'Planning', 'Review:1.7:4.2', 0)
  assert.equal(start.phase, 'catching-up')
  const next = sampleFloor(start, 'In review', 'Testing:0:1', 1500)
  assert.equal(sampleFloor(next, 'In review', undefined, 3499).phase, 'catching-up')
  assert.equal(sampleFloor(next, 'In review', 'Review:0:1', 1700).phase, 'matched')
  const stalled = sampleFloor(next, 'In review', 'Testing:1:2', 3500)
  assert.deepEqual(stalled, { phase: 'stalled', expected: 'Review', observed: 'Testing' })
  assert.equal(sampleFloor(stalled, 'In review', 'Review:0:1', 3700), stalled)
})

test('report distinguishes an independently verified delivery from replay and a missing sample', () => {
  const lines = [
    '# Factory developer workflow • 2026-12-29T05:52:55Z',
    '1s · 04-builder · 44 visible frame intervals · median 16.7 ms · p95 18 ms · max 115.2 ms · 1 over 100 ms · 2 background interruptions',
    '2s · 06-revision · No visible frame timing samples',
    '3s · [delivery · 36 independent discount checks passed](delivery-contract.txt)',
  ]
  const partial = summarizeRun(lines.join('\n'))!
  assert.equal(partial.delivery, false)
  assert.equal(partial.frames.length, 1)
  lines.push('4s · The new worktree matches the downloaded patch.')
  const verified = summarizeRun(lines.join('\n'))!
  assert.equal(verified.delivery, true)
  assert.equal(verified.replay, false)
  const table = comparison({ id: 'run-123456', ...verified }, [])
  assert.match(table, /Verified \| Unconfirmed/)
  assert.match(table, /Builder \| 44 \| 16.7 \| 18 \| 115.2 \| 1 \| 2/)
  assert.doesNotMatch(table, /\| run-123456 \| Revision/)
})

test('review failures end observation before floor sampling and ignore late success', () => {
  const active = observeTurn({ phase: 'following' }, 'Testing')
  for (const stage of ['Blocked', 'Stalled', 'Stopped', 'Failed', 'Interrupted']) {
    const ended = observeTurn(active, stage)
    assert.deepEqual(ended, { phase: 'ended', reason: stage })
    assert.equal(observeTurn(ended, 'In review'), ended)
    assert.equal(observeTurn(ended, 'Completed'), ended)
  }
})

test('manual review follows automatic filing once and rejects stale or invalid stages', () => {
  const active = observeTurn({ phase: 'following' }, 'Building')
  const reopen = observeTurn(active, 'Completed')
  assert.equal(reopen.phase, 'reopening')
  assert.equal(observeTurn(reopen, 'Completed').phase, 'ended')
  const manual = observeTurn(reopen, 'In review')
  assert.equal(manual.phase, 'reviewing')
  assert.deepEqual(observeTurn(active, 'In review'), manual)
  assert.deepEqual(observeTurn(manual, 'In review'), manual)
  assert.equal(observeTurn(manual, 'Testing').phase, 'ended')
  assert.equal(observeTurn(active, 'Unknown').phase, 'ended')
})

test('the scoped repair allows the harness to verify it before operator review', () => {
  assert.equal(permitsVerification('Edit only ledger.mjs with apply_patch.'), false)
  assert.equal(permitsVerification(repairInstructions), true)
  assert.match(repairInstructions, /Changes are restricted to ledger\.mjs\./)
})
