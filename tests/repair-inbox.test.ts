import assert from 'node:assert/strict'
import test from 'node:test'
import {
  filterRepairs,
  inboxGroup,
  repairCursor,
  repairInboxPage,
  type RepairCursor,
  type RepairInboxPage,
  type RepairInboxRow,
} from '../shared/repairInbox.ts'
import type { RepairProgress } from '../shared/repairProgress.ts'

function identity(n: number) {
  return {
    id: '00000000-0000-4000-8000-' + n.toString(16).padStart(12, '0'),
    project: 'local/site',
    root: 'branch-' + 'a'.repeat(32),
    branch: 'fix/Login-' + n,
    head: 'deaf' + '0'.repeat(36),
    digest: 'b'.repeat(64),
    title: 'Restore sign-in ' + n,
    updated: 100,
  }
}
const target = 'c'.repeat(24)
function ready(n: number, phase: RepairProgress['phase']): RepairInboxRow {
  return {
    receipt: { ...identity(n), phase: 'ready', target },
    channel: 'web_review',
    progress: { phase },
  }
}
function pending(n: number, phase: 'creating' | 'created' | 'failed'): RepairInboxRow {
  return {
    receipt: phase === 'created' ? { ...identity(n), phase, target } : { ...identity(n), phase },
    channel: 'ops',
  }
}
const page = (...rows: unknown[]) => repairInboxPage.safeParse({ rows }).success

test('receipt and child phases enforce the row boundary and valid discussion channels', () => {
  const item = ready(3, 'unavailable')
  assert.ok(page(item))
  assert.ok(page({ receipt: item.receipt, progress: item.progress }))
  assert.equal(page({ receipt: item.receipt }), false)
  for (const phase of ['creating', 'created', 'failed'] as const) {
    const row = pending(2, phase)
    assert.ok(page(row))
    assert.equal(page({ ...row, progress: { phase: 'draft' } }), false)
  }
  for (const channel of ['', '#review', 'Review', 'a/b', 'a'.repeat(33), null])
    assert.equal(page({ ...item, channel }), false)
  for (const invalid of [
    { ...item, body: 'private' },
    { ...item, progress: { phase: 'working', path: 'private' } },
    { ...item, receipt: { ...item.receipt, brief: 'private' } },
    { ...item, progress: { phase: 'unsupported' } },
  ])
    assert.equal(page(invalid), false)
  assert.equal(repairInboxPage.safeParse({ rows: [item], extra: [] }).success, false)
})

test('only a full page may continue with its exact last cursor in descending timestamp and ID order', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ready(12 - i, 'working'))
  const { id, updated } = rows[11].receipt
  const next: RepairCursor = { id, updated }
  const parsed: RepairInboxPage = repairInboxPage.parse({ rows, next })
  assert.deepEqual(parsed, { rows, next })
  assert.ok(page())
  assert.ok(page(...rows))
  assert.ok(page(rows[11], { ...rows[0], receipt: { ...rows[0].receipt, updated: 99 } }))
  assert.equal(page(...rows, ready(0, 'draft')), false)
  assert.equal(page(...rows.toReversed()), false)
  assert.equal(page(rows[0], { ...rows[1], receipt: { ...rows[1].receipt, updated: 101 } }), false)
  assert.equal(page(rows[0], { ...rows[0], receipt: { ...rows[0].receipt, updated: 99 } }), false)
  for (const invalid of [
    { rows: [], next },
    { rows: rows.slice(1), next },
    { rows, next: { id: rows[0].receipt.id, updated } },
    { rows, next: { id, updated: updated - 1 } },
    { rows, next: { id, updated, extra: true } },
  ])
    assert.equal(repairInboxPage.safeParse(invalid).success, false)
  for (const bad of [{ id: 'bad', updated }, { id, updated: -1 }, { id, updated: 0.1 }, { id }])
    assert.equal(repairCursor.safeParse(bad).success, false)
})

test('inbox groups cover receipt creation, interrupted work, review and historical outcomes', () => {
  const phases: Record<RepairProgress['phase'], ReturnType<typeof inboxGroup>> = {
    draft: 'Drafts',
    discarded: 'History',
    working: 'Running',
    ready: 'Running',
    approval: 'Needs you',
    paused: 'Needs you',
    pausing: 'Running',
    blocked: 'Needs you',
    recovering: 'Needs you',
    interrupted: 'Needs you',
    stopped: 'History',
    exhausted: 'Needs you',
    review: 'Needs you',
    approved: 'History',
    unavailable: 'Needs you',
  }
  for (const phase of Object.keys(phases) as RepairProgress['phase'][]) {
    const item = ready(1, phase)
    assert.equal(inboxGroup(item), phases[phase], phase)
    assert.equal(
      inboxGroup({ ...item, channel: undefined }),
      phases[phase] === 'History' ? 'History' : 'Needs you',
    )
  }
  assert.equal(inboxGroup(pending(1, 'created')), 'Needs you')
  assert.equal(inboxGroup(pending(1, 'creating')), 'Needs you')
  assert.equal(inboxGroup(pending(1, 'failed')), 'History')
})

test('approval, review, blockers and recovery lead with stable ties without changing cursor order', () => {
  const rows = [
    ready(10, 'working'),
    ready(9, 'review'),
    pending(8, 'failed'),
    ready(7, 'blocked'),
    ready(6, 'draft'),
    pending(5, 'created'),
    ready(4, 'review'),
    ready(3, 'approval'),
    ready(2, 'interrupted'),
    ready(1, 'ready'),
  ]
  const expected = [3, 9, 4, 7, 5, 2, 6, 10, 1, 8].map((n) => rows[10 - n])
  const before = structuredClone(rows)
  assert.deepEqual(filterRepairs(rows, 'All', '  '), expected)
  assert.deepEqual(filterRepairs(rows, 'Needs you', ''), expected.slice(0, 6))
  assert.deepEqual(filterRepairs(rows, 'Running', ''), [rows[0], rows[9]])
  assert.deepEqual(filterRepairs(rows, 'Drafts', ''), [rows[4]])
  assert.deepEqual(filterRepairs(rows, 'History', ''), [rows[2]])
  assert.deepEqual(rows, before)
})

test('search is case insensitive, limits hashes to prefixes and never matches private receipt identifiers', () => {
  const item = ready(2, 'approved')
  item.progress = { phase: 'approved', revision: 'facade' + '7'.repeat(58) }
  for (const query of ['SIGN-in', '  LOGIN-2 ', 'WEB_REV', '#Web', 'DEAF0', 'FaCaDe'])
    assert.deepEqual(filterRepairs([item], 'History', query), [item])
  for (const query of [
    'eaf00',
    'acade',
    '77777',
    item.receipt.digest,
    item.receipt.id,
    item.receipt.root,
    target,
  ])
    assert.deepEqual(filterRepairs([item], 'All', query), [])
  assert.deepEqual(filterRepairs([item], 'Running', 'login'), [])
})
