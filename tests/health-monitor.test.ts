import { test } from 'node:test'
import assert from 'node:assert/strict'
import { healthMonitor, pressure, workspaceSignal } from '../src/workspace/healthMonitor.ts'
import type { WorkspaceHealth } from '../shared/workspaceHealth.ts'

const normal = { phase: 'available', availableBytes: 2 ** 31, totalBytes: 2 ** 36 } as const
const clear: WorkspaceHealth = {
  disk: { checkout: normal, journal: { phase: 'memory' } },
  checkedAt: 1000,
  journal: { phase: 'clear', pending: 0 },
}
const pending: WorkspaceHealth = { ...clear, journal: { phase: 'pending', pending: 1 } }

test('a repair preempts late reads and excludes all other actions until confirmed', async () => {
  const actions: string[] = []
  const reads: Array<(health: WorkspaceHealth) => void> = []
  const monitor = healthMonitor(async (input) => {
    actions.push(input.action)
    return new Promise((resolve) => reads.push(resolve))
  })
  await monitor.send('retry-journal')
  const stale = monitor.send('poll')
  await monitor.send('poll')
  const refresh = monitor.send('refresh')
  reads[1](pending)
  await refresh
  const delayed = monitor.send('poll')
  const retry = monitor.send('retry-journal')
  for (const action of ['retry-journal', 'refresh', 'poll'] as const) await monitor.send(action)
  reads[0](clear)
  await stale
  assert.equal(monitor.snapshot().phase, 'repairing')
  reads[3](clear)
  await retry
  reads[2](pending)
  await delayed
  await monitor.send('retry-journal')
  assert.deepEqual(actions, ['status', 'status', 'status', 'retry-journal'])
  assert.deepEqual(monitor.snapshot(), { phase: 'ready', last: clear, receipt: 'recovered' })
})

test('an unconfirmed repair keeps the warning until the next status, without implicit retries', async () => {
  const actions: string[] = []
  const monitor = healthMonitor(async (input) => {
    actions.push(input.action)
    if (actions.length === 3) throw Error('lost confirmation')
    return actions.length < 4 ? pending : clear
  })
  await monitor.send('poll')
  await monitor.send('retry-journal')
  assert.deepEqual(monitor.snapshot(), { phase: 'ready', last: pending, receipt: 'incomplete' })
  await monitor.send('retry-journal')
  assert.equal(monitor.snapshot().phase, 'failed')
  assert.equal(workspaceSignal(monitor.snapshot(), false).tone, 'danger')
  await monitor.send('poll')
  assert.equal(workspaceSignal(monitor.snapshot(), false).tone, 'normal')
  assert.deepEqual(actions, ['status', 'retry-journal', 'retry-journal', 'status'])
})
test('the most urgent known volume or failed save takes priority over unknown space', () => {
  const unknown = { phase: 'unknown' } as const
  const critical = {
    ...clear,
    disk: { journal: { ...normal, availableBytes: 0 }, checkout: unknown },
  }
  assert.equal(pressure(clear), 'normal')
  assert.equal(pressure({ ...clear, disk: { checkout: unknown, journal: normal } }), 'unknown')
  assert.equal(
    pressure({
      ...clear,
      disk: { checkout: { ...normal, availableBytes: 2 ** 27 }, journal: unknown },
    }),
    'low',
  )
  assert.equal(pressure(critical), 'critical')
  assert.equal(workspaceSignal({ phase: 'ready', last: critical }, true).label, 'Save failed')
  assert.equal(workspaceSignal({ phase: 'ready', last: critical }, false).tone, 'danger')
})
