import assert from 'node:assert/strict'
import test from 'node:test'
import { probeRecheck } from '../server/codex/probeRecheck.ts'

test('only a fresh successful rerun of the same assertion requests a second opinion', () => {
  const command = "node -e 'assert.deepEqual(readFileSync(path), Buffer.from(expected))'"
  const failed = { type: 'command_execution', id: 'first', command, status: 'failed', exit_code: 1 }
  const pass = { ...failed, status: 'completed', id: 'second', exit_code: 0 }
  const probe = probeRecheck()
  probe.start(pass.id, command)
  probe.finish(failed, true)
  probe.finish(pass, true)
  assert.equal(probe.needsRetry(), false)
  for (const other of [
    'node --test',
    command.replace('path', 'other'),
    "node -e 'assert.equal(1,1)'",
  ]) {
    probe.start(pass.id, other)
    probe.finish({ ...pass, command: other }, true)
    assert.equal(probe.needsRetry(), false)
  }
  probe.start(pass.id, command)
  probe.finish(pass, false)
  assert.equal(probe.needsRetry(), false)
  const corrected = command.replace(
    'assert.deepEqual',
    'assert.equal(expected.length,199);assert.deepEqual',
  )
  probe.start(pass.id, corrected)
  probe.finish({ ...pass, command: corrected }, true)
  assert.equal(probe.needsRetry(), true)
})
