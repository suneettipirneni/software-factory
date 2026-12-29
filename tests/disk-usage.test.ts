import assert from 'node:assert/strict'
import { mkdtemp, readdir, rmdir, statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { diskUsage } from '../server/db/diskUsage.ts'
import { volumePressure, type Volume } from '../shared/diskUsage.ts'

test('pressure uses strict binary thresholds and distinguishes full disks from unknown readings', () => {
  const MiB = 1024 ** 2
  const pressure = (availableBytes: number) =>
    volumePressure({ phase: 'available', availableBytes, totalBytes: 2048 * MiB })
  assert.equal(pressure(0), 'critical')
  assert.equal(pressure(64 * MiB - 1), 'critical')
  assert.equal(pressure(64 * MiB), 'low')
  assert.equal(pressure(1024 * MiB - 1), 'low')
  assert.equal(pressure(1024 * MiB), 'normal')
  assert.equal(volumePressure({ phase: 'unknown' }), 'unknown')
})

test('checkout and journal probes use existing directories and isolate unavailable volumes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'factory-volume-'))
  t.after(() => rmdir(dir))
  const missing = join(dir, 'missing')
  const database = join(dir, 'journal.sqlite')
  const badDatabase = join(missing, 'journal.sqlite')
  const stats = await statfs(dir)
  function available(value: Volume | { phase: 'memory' }) {
    assert.equal(value.phase, 'available')
    assert.equal(value.totalBytes, stats.blocks * stats.bsize)
    // Other processes can change free space between system calls.
    assert.ok(value.availableBytes >= 0 && value.availableBytes <= value.totalBytes)
    assert.equal(value.availableBytes % stats.bsize, 0)
  }
  const both = await diskUsage(dir, database)
  available(both.checkout)
  available(both.journal)
  const checkoutOnly = await diskUsage(dir, badDatabase)
  available(checkoutOnly.checkout)
  assert.deepEqual(checkoutOnly.journal, { phase: 'unknown' })
  const journalOnly = await diskUsage(missing, database)
  assert.deepEqual(journalOnly.checkout, { phase: 'unknown' })
  available(journalOnly.journal)
  assert.deepEqual(await diskUsage(missing, badDatabase), {
    checkout: { phase: 'unknown' },
    journal: { phase: 'unknown' },
  })
  assert.deepEqual(await readdir(dir), [])
})

test('in-memory journals have no volume even when the checkout is unavailable', async () => {
  const usage = await diskUsage(tmpdir(), ':memory:')
  assert.equal(usage.checkout.phase, 'available')
  assert.deepEqual(usage.journal, { phase: 'memory' })
  assert.deepEqual(await diskUsage('\0', ':memory:'), {
    checkout: { phase: 'unknown' },
    journal: { phase: 'memory' },
  })
})
