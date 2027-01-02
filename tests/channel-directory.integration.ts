import { once } from 'node:events'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { launch } from '../server/harness.ts'

test(
  'channel reads are bound to a live turn and excluded from side runs',
  { timeout: 20000 },
  async (t) => {
    for (const side of [false, true]) {
      const seen: unknown[] = []
      const job = launch(
        '.',
        { prompt: 'Verify channel directory', access: 'read-only', effort: 'medium', side },
        resolve('tests/fixtures/codex'),
        {
          id: crypto.randomUUID(),
          record() {},
          channels(input) {
            seen.push(input)
            return { channels: [{ channel: 'engineering' }] }
          },
        },
      )
      t.after(() => {
        if (!job.done) job.stop()
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      assert.deepEqual(seen, side ? [] : [{}])
      assert.match(job.events.join(''), side ? /No channels/ : /Read engineering/)
    }
  },
)
