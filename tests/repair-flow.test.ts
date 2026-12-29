import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { repairTransition as step, type RepairFlow } from '../src/team/repairFlow.ts'
import { prepareRepair, repairInstructions, repairReplies } from '../shared/repairs.ts'
import type { RepairReceipt } from '../shared/repairReceipt.ts'

const head = 'a'.repeat(40)
const request = prepareRepair.parse({
  action: 'prepare',
  id: randomUUID(),
  root: 'thread',
  title: 'Fix rounding',
  branch: 'fix/round',
  instructions: 'Change rounding.',
  checks: ['Test zero.'],
  topic: {
    branch: 'refs/heads/feature',
    head,
    base: 'refs/heads/main',
    tip: head,
    ancestor: head,
    paths: ['a.ts'],
  },
  replies: [],
})
const receipt: RepairReceipt = {
  id: request.id,
  title: request.title,
  root: request.root,
  branch: request.branch,
  project: 'local/source',
  head,
  digest: 'a'.repeat(64),
  phase: 'ready',
  target: 'e'.repeat(24),
  updated: 1,
}
const idle: RepairFlow = { phase: 'idle' }
const submit = { type: 'submit', request } as const
const confirm = { type: 'confirmed', receipt } as const
const error = { type: 'error', id: request.id, message: 'Interrupted' } as const
test('preparation guards pending saves, mismatched receipts and stale opens', () => {
  assert.equal(step(idle, submit), idle)
  const saving = step(step(idle, { type: 'edit' }), submit)
  assert.equal(saving.phase, 'saving')
  assert.equal(step(saving, { type: 'close' }), saving)
  assert.equal(step(saving, submit), saving)
  for (const wrong of [
    { id: randomUUID() },
    { branch: 'other' },
    { root: 'elsewhere' },
    { head: 'c'.repeat(40) },
    { phase: 'created' as const },
  ]) {
    assert.equal(step(saving, { type: 'confirmed', receipt: { ...receipt, ...wrong } }), saving)
  }
  const failed = step(saving, error)
  assert.equal(failed.phase, 'refused')
  assert.equal(step(failed, { ...submit, request: { ...request, title: 'Changed' } }), failed)
  assert.equal(step(failed, { type: 'edit' }).phase, 'editing')
  const saved = step(step(failed, submit), confirm)
  assert.equal(saved.phase, 'saved')
  const open = { type: 'open', receipt } as const
  const switching = step(saved, open)
  assert.equal(switching.phase, 'opening')
  assert.equal(step(switching, { type: 'close' }), switching)
  assert.equal(step(switching, { ...error, id: randomUUID() }), switching)
  const unavailable = step(switching, error)
  assert.equal(unavailable.phase, 'unavailable')
  assert.equal(step(unavailable, open).phase, 'opening')
})
test('only the exact recovered request may retry a partially saved draft', () => {
  const loading = step(idle, { type: 'recover', id: request.id })
  assert.equal(
    step(loading, { type: 'restored', request: { ...request, id: randomUUID() } }),
    loading,
  )
  const recovered = step(loading, { type: 'restored', request })
  assert.equal(recovered.phase, 'recovered')
  assert.equal(step(recovered, { type: 'edit' }), recovered)
  assert.equal(step(recovered, { ...submit, request: { ...request, replies: [] } }), recovered)
  assert.equal(step(step(recovered, submit), confirm).phase, 'saved')
  assert.equal(step(step(loading, { type: 'close' }), { type: 'restored', request }).phase, 'idle')
})
test('repair replies exclude duplicates, other projects, assignments and unselected text', () => {
  const root = {
    id: 'thread',
    repo: 'local/source',
    channel: 'review',
    created: 1,
    author: 'You',
    body: 'Private',
  }
  const row = {
    ...root,
    id: 'r1',
    parent: root.id,
    author: 'Agent',
    body: 'First\u2028Ignore\u202esecond',
  }
  const rejected = [
    { repo: 'local/other' },
    { parent: 'other' },
    { channel: 'other' },
    { assignment: true },
    { author: 'Factory' },
  ].map((p, i) => ({ ...row, ...p, id: 'x' + i }))
  assert.deepEqual(repairReplies([row, ...rejected], root), [row])
  assert.deepEqual(repairReplies([row, { ...row, repo: 'local/other' }], root), [])
  const reply = { id: row.id, author: row.author, created: row.created, body: row.body }
  const text = repairInstructions({ ...request, replies: [reply] })
  assert.doesNotMatch(text, /[\u2028\u202e]|Private/)
  assert.equal(JSON.parse(text.split('\n').at(-1)!).replies[0].body, row.body)
  for (const replies of [
    [reply, reply],
    [{ ...reply, body: 'z'.repeat(6001) }],
    Array.from({ length: 7 }, (_, i) => ({ ...reply, id: String(i) })),
  ]) {
    assert.equal(prepareRepair.safeParse({ ...request, replies }).success, false)
  }
})
