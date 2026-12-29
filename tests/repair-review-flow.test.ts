import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  approvalProof,
  compareApproval,
  repairRead,
  hasMatchingSelection,
  type RepairRead,
} from '../src/transcript/repairReviewFlow.ts'
import type { RepairReview } from '../shared/repairChanges.ts'

const goal = 'target'
const file = { id: 'f', path: 'docs/file.md' }
const empty: RepairRead = { phase: 'idle' }
const listed: RepairReview = {
  files: [],
  omitted: 0,
  revision: 'a',
  untracked: [file],
  hidden: 0,
  additions: [],
}
const included = { ...listed, revision: 'b', additions: [{ ...file, patch: 'one' }] }
function receive(state: RepairRead, data: RepairReview, scope = goal) {
  const read = { goal: scope, selected: data.additions.map((f) => f.id) }
  return repairRead(repairRead(state, { type: 'load', read }), { type: 'received', read, data })
}

test('exclusion acknowledgement is explicit, scoped and reset on every new preview', () => {
  for (const view of [listed, { ...included, hidden: 1 }, { ...included, omitted: 1 }]) {
    const ready = receive(empty, view)
    assert.equal(approvalProof(ready, goal), undefined)
    const ack = repairRead(ready, { type: 'acknowledge', value: true })
    assert.equal(approvalProof(ack, goal)?.acknowledged, true)
    assert.equal(approvalProof(ack, 'elsewhere'), undefined)
    assert.equal(approvalProof(receive(ack, view), goal), undefined)
  }
  const selected = receive(receive(empty, listed), included)
  assert.deepEqual(approvalProof(selected, goal), {
    revision: 'b',
    selected: ['f'],
    acknowledged: false,
  })
  assert.equal(approvalProof(receive(selected, listed), goal), undefined)
})

test('a newer read, a different goal and leaving the inspector invalidate old responses', () => {
  const read = { goal, selected: [] }
  const loading = repairRead(empty, { type: 'load', read })
  for (const state of [
    repairRead(loading, { type: 'load', read: { ...read } }),
    receive(loading, included, 'other'),
    repairRead(loading, { type: 'leave' }),
  ]) {
    assert.equal(repairRead(state, { type: 'failed', read, message: 'offline' }), state)
    assert.equal(repairRead(state, { type: 'received', read, data: listed }), state)
    assert.equal(approvalProof(state, goal), undefined)
  }
})

test('changed bytes require confirmation through another refresh, failure, retry and selection change', () => {
  const prev = receive(empty, included)
  const edited = { ...included, revision: 'c', additions: [{ ...file, patch: 'two' }] }
  const changed = receive(prev, edited)
  assert.equal(changed.phase, 'changed')
  assert.equal(repairRead(changed, { type: 'acknowledge', value: true }), changed)
  const read = { goal, selected: ['f'] }
  const failed = repairRead(repairRead(changed, { type: 'load', read }), {
    type: 'failed',
    read,
    message: 'offline',
  })
  assert.equal(failed.phase, 'failed')
  const retry = receive(receive(failed, listed), edited)
  assert.equal(retry.phase, 'changed')
  assert.equal(approvalProof(retry, goal), undefined)
  assert.equal(approvalProof(repairRead(retry, { type: 'confirm' }), goal)?.revision, 'c')
  assert.equal(receive(changed, included, 'other').phase, 'ready')
  const simultaneous = { ...included, files: [{ path: 'a', patch: 'updated' }] }
  assert.equal(receive(receive(empty, listed), simultaneous).phase, 'changed')
})

test('stale approval errors are tied to the submitted revision', () => {
  const ready = receive(empty, included)
  const reject = { type: 'rejected' as const, revision: 'b', message: 'drift' }
  assert.equal(repairRead(ready, { ...reject, revision: 'a' }), ready)
  const stale = repairRead(ready, reject)
  assert.equal(stale.phase, 'stale')
  assert.equal(approvalProof(stale, goal), undefined)
  assert.equal(receive(stale, included).phase, 'changed')
})

test('mismatched, duplicated and re-attributed additions fail closed', () => {
  const read = { goal, selected: ['f'] }
  const loading = repairRead(empty, { type: 'load', read })
  for (const data of [
    listed,
    { ...included, untracked: [file, file] },
    { ...included, untracked: [{ ...file, path: 'other' }] },
  ]) {
    assert.equal(repairRead(loading, { type: 'received', read, data }).phase, 'failed')
  }
  const other = { id: 'g', path: 'g', patch: 'two' }
  assert.equal(
    hasMatchingSelection(
      { ...included, untracked: [file, other], additions: [...included.additions, other] },
      ['f', 'f'],
    ),
    false,
  )
})

test('reopened records distinguish selection drift, checkout drift and unavailable paths', () => {
  const proof = approvalProof(receive(empty, included), goal)!
  assert.deepEqual(compareApproval(proof, listed), {
    phase: 'different-selection',
    paths: [file.path],
  })
  assert.equal(compareApproval(proof, { ...listed, untracked: [] }).phase, 'unavailable')
  assert.equal(compareApproval(proof, included).phase, 'matches')
  assert.equal(compareApproval(proof, { ...included, revision: 'other' }).phase, 'changed')
  assert.deepEqual(compareApproval({ ...proof, selected: [] }, included), {
    phase: 'different-selection',
    paths: [],
  })
})
