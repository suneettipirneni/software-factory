import test from 'node:test'
import assert from 'node:assert/strict'
import {
  attachEvidence,
  discussionQueue,
  transitionApproval,
} from '../src/transcript/reviewDesk.ts'

test('approval rejects blocked, duplicate and late events and permits retry after failure', () => {
  const idle = { phase: 'idle' } as const
  const submit = { type: 'submit', allowed: true } as const
  const reject = { type: 'reject', message: 'Offline' } as const
  assert.equal(transitionApproval(idle, { ...submit, allowed: false }), idle)
  assert.equal(transitionApproval(idle, { type: 'confirm' }), idle)
  const saving = transitionApproval(idle, submit)
  assert.equal(saving.phase, 'saving')
  assert.equal(transitionApproval(saving, submit), saving)
  const failed = transitionApproval(saving, reject)
  assert.deepEqual(failed, { phase: 'rejected', message: 'Offline' })
  assert.equal(transitionApproval(failed, { ...submit, allowed: false }), failed)
  const confirmed = transitionApproval(transitionApproval(failed, submit), { type: 'confirm' })
  assert.equal(confirmed.phase, 'confirmed')
  assert.equal(transitionApproval(confirmed, reject), confirmed)
  assert.equal(transitionApproval(confirmed, submit), confirmed)
})

test('drafts stay actionable even on resolved patches and other threads retain source order', () => {
  const open = { id: 'a', path: 'cart.ts', index: 0, body: 'Tax?', resolved: false }
  const closed = { ...open, id: 'b', resolved: true, replyDraft: ' ' }
  const draft = { ...closed, id: 'c', replyDraft: 'Recheck' }
  const other = { ...open, id: 'd' }
  assert.deepEqual(discussionQueue([open, closed, draft, other]), {
    attention: [draft, open, other],
    resolved: [closed],
    open: 2,
    drafts: 1,
  })
})

test('curation keeps manual notes and source text intact across repeat attachments', () => {
  const entry = 'SF-42 · Tester · Failed\npnpm test\nTimeout'
  const manual = 'Reran locally. '
  const result = attachEvidence(manual, [entry, entry, ' '])
  assert.equal(result, manual + '\n\n' + entry)
  assert.equal(attachEvidence(result, [entry]), result)
  assert.equal(attachEvidence(undefined, []), undefined)
})
