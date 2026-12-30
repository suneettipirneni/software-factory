import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { supervisor } from '../server/codex/supervisor.ts'
import { openStore } from '../server/storage.ts'

test('a failed regression follows the exact session through restart, questions and selective reruns', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-verification-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const binary = resolve('tests/fixtures/codex')
  let previous: string | undefined
  let thread: string | undefined
  async function turn(prompt: string) {
    const db = openStore(dir, join(dir, 'journal.sqlite'))
    const runner = supervisor(dir, binary, db)
    try {
      const id = randomUUID()
      const request = {
        access: 'workspace-write' as const,
        effort: 'medium' as const,
        origin: { repo: 'demo', source: 147, reporter: 'Builder' },
        prompt: 'Carry fixture ' + prompt,
      }
      const job = runner.start({ ...request, thread }, id, {
        ...request,
        id: previous,
        session: { title: 'Refund', instructions: request.prompt },
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed', job.events.at(-1))
      const events = job.events.map((line) => JSON.parse(line))
      assert.equal(events.filter((e) => e.type === 'turn.started').length, 1)
      if (thread) assert.equal(job.thread, thread)
      thread = job.thread
      previous = id
      const tasks = db.snapshot().tasks
      assert.ok(tasks)
      assert.equal(
        db.compareAndSave({ key: 'tasks', value: tasks }, db.revision('tasks')).phase,
        'saved',
      )
      return events.at(-1).verificationGap
    } finally {
      runner.close()
      db.close()
    }
  }
  assert.equal(await turn('fail single turn'), 'failed')
  assert.equal(await turn('explain'), 'failed')
  assert.equal(await turn('unrelated'), 'failed')
  assert.equal(await turn('skipped'), 'failed')
  assert.equal(await turn('fixed'), undefined)
  assert.equal(await turn('explain'), undefined)
})
