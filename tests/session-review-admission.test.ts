import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { openStore } from '../server/storage.ts'

test('recovering a review retains the latest operator checklist and notes on reload', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const request = {
    access: 'workspace-write' as const,
    effort: 'medium' as const,
    prompt: 'Correct the price.',
    origin: { source: 41, repo: 'shop', reporter: 'Engineer' },
  }
  const first = randomUUID()
  db.start(first, request.access, request)
  const saved = db.snapshot().tasks![0]
  const acceptance = [{ text: 'Operator confirmed the receipt', done: true }]
  const note = 'Keep the receipt for the morning shift.'
  const updated = { ...saved, following: false, outcome: 'failed', acceptance, failureNote: note }
  assert.equal(
    db.compareAndSave({ key: 'tasks', value: [updated] }, db.revision('tasks')).phase,
    'saved',
  )

  const second = randomUUID()
  db.start(second, request.access, {
    ...request,
    id: first,
    retryReview: true,
    prompt: 'Retry review',
  })
  const [resumed] = db.snapshot().tasks!
  assert.equal(resumed.job, second)
  assert.equal(resumed.following, true)
  assert.deepEqual(resumed.acceptance, acceptance)
  assert.equal(resumed.failureNote, note)
})
