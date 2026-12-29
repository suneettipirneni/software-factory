import assert from 'node:assert/strict'
import test from 'node:test'
import { canExport, handoffState, reportFlow } from '../src/workspace/reportFlow.ts'
import { handoffLimit } from '../src/workspace/deliverySummary.ts'

const draft = { id: 'first', title: 'Release', body: 'Original', repo: 'web' }
const next = { ...draft, id: 'second' }
const start = { phase: 'open', mode: 'Write', draft } as const

test('report switching confirms edits and rejects events from another project', () => {
  assert.equal(
    reportFlow(start, { type: 'open', next: { ...next, repo: 'other' }, dirty: false }),
    start,
  )
  const confirm = reportFlow(start, { type: 'open', next, dirty: true })
  assert.equal(confirm.phase, 'confirm')
  assert.equal(reportFlow(confirm, { type: 'tab', mode: 'Queue' }), confirm)
  assert.deepEqual(reportFlow(confirm, { type: 'cancel' }), start)
  const switched = reportFlow(confirm, { type: 'switch' })
  assert.equal(switched.draft.id, 'second')
  assert.equal(switched.mode, 'Preview')
  assert.equal(reportFlow(switched, { type: 'edit', draft }), switched)
})

test('report imports handle read failure and retry without allowing obsolete results', () => {
  const reading = reportFlow(start, { type: 'read', request: '1' })
  const error = reportFlow(reading, { type: 'failed', request: '1', message: 'Retry' })
  assert.equal(error.phase, 'read-error')
  const retry = reportFlow(error, { type: 'read', request: '2' })
  assert.equal(reportFlow(retry, { type: 'imported', request: '1', next, dirty: false }), retry)
  const edited = reportFlow(retry, { type: 'edit', draft: { ...draft, body: 'New work' } })
  assert.equal(reportFlow(edited, { type: 'imported', request: '2', next, dirty: false }), edited)
  assert.equal(
    reportFlow(retry, { type: 'imported', request: '2', next, dirty: true }).phase,
    'confirm',
  )
  assert.equal(
    reportFlow(retry, { type: 'imported', request: '2', next, dirty: false }).draft,
    next,
  )
})

test('only an active package editor advances to Queue on completion', () => {
  assert.equal(reportFlow(start, { type: 'queued' }), start)
  assert.equal(reportFlow(start, { type: 'packages', draft: { ...draft, body: '' } }), start)
  const open = reportFlow(start, { type: 'packages', draft })
  assert.equal(open.phase, 'packages')
  assert.equal(reportFlow(open, { type: 'queued' }).mode, 'Queue')
  assert.deepEqual(reportFlow(open, { type: 'cancel' }), start)
})

test('handoff transition preserves edits through stale selection, refresh and reselection', () => {
  const edits = { text: 'Custom', original: 'One' }
  assert.equal(handoffState('').phase, 'empty')
  assert.equal(handoffState('One').phase, 'generated')
  assert.equal(handoffState('One', edits).phase, 'edited')
  const stale = handoffState('Two', edits)
  assert.equal(stale.phase, 'stale')
  assert.equal(stale.text, edits.text)
  assert.equal(canExport(stale), false)
  assert.equal(canExport(handoffState('', edits)), false)
  assert.equal(canExport(handoffState('One', edits)), true)
  assert.equal(canExport(handoffState('Two')), true)
  assert.equal(
    canExport(handoffState('One', { ...edits, text: 'x'.repeat(handoffLimit + 1) })),
    false,
  )
})
