import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeQueue } from '../src/workspace/writeQueue.ts'

test('failed snapshots block switching without stranding other collections', async () => {
  const calls: string[] = []
  let offline = true
  const q = writeQueue(
    async (s) => {
      calls.push(s.key)
      if (offline && s.key === 'team') throw Error('disk full')
    },
    () => {},
  )
  q.enqueue({ key: 'team', value: [] })
  q.enqueue({ key: 'projects', value: ['a'] })
  await assert.rejects(q.flush(), /disk full/)
  assert.equal(q.unsaved(), true)
  offline = false
  await q.flush()
  assert.deepEqual(calls, ['team', 'projects', 'team', 'team'])
  assert.equal(q.unsaved(), false)
})
test('a superseded failure cannot replace a newer edit during a flush', async () => {
  const values: unknown[] = []
  const q = writeQueue(
    async (s) => {
      values.push(s.value)
      if (values.length === 1) {
        q.enqueue({ key: 'projects', value: ['new'] })
        throw Error('stale')
      }
    },
    () => assert.fail('stale failure'),
  )
  q.enqueue({ key: 'projects', value: ['old'] })
  await q.flush()
  assert.deepEqual(values, [['old'], ['new']])
  assert.equal(q.unsaved(), false)
})

test('dirty state never clears between a superseded save, unrelated edit and retry', async () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const dirty: boolean[] = []
  const sent: string[] = []
  let blocked = true
  const q = writeQueue(
    async (row) => {
      sent.push(row.key)
      if (sent.length === 1) await gate
      if (row.key === 'team' && blocked) throw Error('disk full')
    },
    () => {},
    (pending) => dirty.push(pending),
  )
  q.enqueue({ key: 'projects', value: ['before'] })
  await Promise.resolve()
  q.enqueue({ key: 'team', value: [] })
  q.enqueue({ key: 'projects', value: ['latest'] })
  release()
  await assert.rejects(q.flush(), /disk full/)
  assert.deepEqual(sent, ['projects', 'team', 'projects', 'team'])
  assert.ok(dirty.length > 0 && dirty.every(Boolean))
  blocked = false
  await q.flush()
  assert.equal(dirty.at(-1), false)
  assert.ok(dirty.slice(0, -1).every(Boolean))
})

test('a flush waits for a write added during the final retry', async () => {
  const calls: string[] = []
  const q = writeQueue(
    async (row) => {
      calls.push(row.key)
      if (calls.length === 1) throw Error('offline')
      if (calls.length === 2) queueMicrotask(() => q.enqueue({ key: 'team', value: [] }))
    },
    () => {},
  )
  q.enqueue({ key: 'projects', value: ['a'] })
  await q.flush()
  assert.deepEqual(calls, ['projects', 'projects', 'team'])
  assert.equal(q.unsaved(), false)
})

test('a scoped retry emits no private rows, cannot double send and respects newer edits', async () => {
  const sent: unknown[] = []
  let full = true
  const q = writeQueue(
    async (row) => {
      sent.push(row.value)
      if (full) throw Error('full')
    },
    () => {},
  )
  let changes = 0
  const unsubscribe = q.subscribe(() => changes++)
  q.enqueue({ key: 'projects', value: ['private'] })
  q.enqueue({ key: 'team', value: [] })
  await q.drain()
  assert.equal(changes, 4)
  assert.deepEqual(q.status(), [
    { key: 'projects', phase: 'failed', reason: 'Could not save projects. full' },
    { key: 'team', phase: 'failed', reason: 'Could not save team. full' },
  ])
  unsubscribe()
  full = false
  q.retry('projects')
  q.retry('projects')
  q.enqueue({ key: 'projects', value: ['updated'] })
  await q.drain()
  q.retry('projects')
  await q.drain()
  assert.deepEqual(sent, [['private'], [], ['updated']])
  assert.equal(changes, 4)
  assert.deepEqual(
    q.status().map((row) => row.key),
    ['team'],
  )
  q.retry('team')
  q.retry('team')
  await q.drain()
  assert.equal(sent.length, 4)
  assert.deepEqual(q.status(), [])
})
