import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { supervisor } from '../server/codex/supervisor.ts'
import { openStore } from '../server/storage.ts'

test('a failed regression follows the exact session through restart, questions and selective reruns', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-verification-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const project = join(dir, 'project')
  mkdirSync(project)
  const binary = resolve('tests/fixtures/codex')
  let previous: string | undefined
  let thread: string | undefined
  async function turn(prompt: string) {
    const db = openStore(project, join(dir, 'journal.sqlite'))
    const runner = supervisor(project, binary, db)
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
      const starts = events.filter((e) => e.type === 'turn.started')
      assert.deepEqual(
        starts.map((e) => e.sessionReview),
        prompt === 'fixed' ? [undefined, 'reviewing'] : [undefined],
      )
      const review = events.filter((e) => e.sessionReview === 'reviewing')
      if (prompt === 'fixed') {
        assert.ok(review.some((e) => e.type === 'thread.started' && e.ephemeral))
        const checks = review.filter(
          (e) => e.type === 'item.completed' && e.item.type === 'command_execution',
        )
        assert.deepEqual(
          checks.map((e) => e.item.exit_code),
          [0, 0],
        )
        assert.match(checks[0].item.aggregated_output, /"minimum":0/)
        assert.match(checks[1].item.command, /^node -e /)
        assert.equal(events.at(-1).sessionReview, 'passed')
        assert.equal(events.at(-1).sessionCompletion, 'checked')
      } else assert.equal(review.length, 0)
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
