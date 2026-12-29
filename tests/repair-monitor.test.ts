import assert from 'node:assert/strict'
import test from 'node:test'
import { repairMonitor, type MonitorState } from '../src/team/repairMonitor.ts'
import type { RepairProgress } from '../shared/repairProgress.ts'

function deferred() {
  let resolve!: (value: RepairProgress) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<RepairProgress>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}
function fixture() {
  const reads: {
    signal: AbortSignal
    result: ReturnType<typeof deferred>
  }[] = []
  const states: MonitorState[] = []
  const monitor = repairMonitor(
    (signal) => {
      const result = deferred()
      reads.push({ signal, result })
      return result.promise
    },
    (s) => states.push(s),
  )
  return { monitor, reads, states }
}

test('collapsed and discarded fixes stop polling, and stale responses cannot replace a reopened thread', async () => {
  const { monitor, reads, states } = fixture()
  await monitor.poll()
  assert.equal(reads.length, 0)
  const first = monitor.read()
  await monitor.poll()
  await monitor.read()
  assert.equal(reads.length, 1)
  monitor.close()
  assert.ok(reads[0].signal.aborted)
  const second = monitor.read()
  reads[1].result.resolve({ phase: 'discarded' })
  await second
  reads[0].result.resolve({ phase: 'approved' })
  await first
  await monitor.poll()
  assert.equal(reads.length, 2)
  assert.deepEqual(states.at(-1), { phase: 'settled', data: { phase: 'discarded' } })
})

test('background failure removes a previous approval and explicit retry recovers', async () => {
  const { monitor, reads, states } = fixture()
  const initial = monitor.read()
  reads[0].result.resolve({ phase: 'approved' })
  await initial
  const next = monitor.poll()
  assert.equal(states.at(-1)?.phase, 'refreshing')
  reads[1].result.reject(Error('offline'))
  await next
  assert.deepEqual(states.at(-1), { phase: 'failed' })
  const retry = monitor.read()
  reads[2].result.resolve({ phase: 'review' })
  await retry
  assert.deepEqual(states.at(-1), { phase: 'settled', data: { phase: 'review' } })
})
