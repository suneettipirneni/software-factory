import assert from 'node:assert/strict'
import { once } from 'node:events'
import { resolve } from 'node:path'
import test from 'node:test'
import { launch } from '../server/harness.ts'

test(
  'work policy and private check feedback reach new and resumed work only',
  { timeout: 15000 },
  async (t) => {
    for (const mode of ['start', 'resume', 'goal', 'side']) {
      const job = launch(
        '.',
        {
          prompt: 'Verify harness policy',
          access: mode === 'start' ? 'workspace-write' : 'read-only',
          effort: 'medium',
          origin: { repo: 'ledger', reporter: 'Builder', source: 1 },
          thread: mode === 'resume' ? crypto.randomUUID() : undefined,
          side: mode === 'side',
        },
        resolve('tests/fixtures/codex'),
        { id: crypto.randomUUID(), record() {}, workSession: mode !== 'goal' },
      )
      t.after(() => {
        if (!job.done) job.stop()
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      const lines = job.events.join('')
      const notes = job.events.filter((line) => JSON.parse(line).type === 'team.update')
      assert.equal(notes.length, mode === 'side' ? 0 : 1)
      assert.doesNotMatch(notes.join(''), /suite failed|standalone commands/)
      if (mode === 'goal' || mode === 'side') {
        assert.match(lines, /No policy/)
        assert.doesNotMatch(lines, /suite failed|standalone commands/)
      } else {
        assert.match(lines, /standalone commands/)
        assert.match(
          lines,
          mode === 'start' ? /isolate and fix the cause/ : /Stay read-only. Isolate/,
        )
      }
    }
  },
)
