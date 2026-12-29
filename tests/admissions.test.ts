import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/storage.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import type { LocalState } from '../shared/contracts.ts'

const queued: LocalState['tasks'][number] = {
  id: 21,
  repo: 'local/example',
  title: 'Verify UI',
  branch: 'main',
  seconds: 0,
  source: 'Local',
  stage: 'Queued',
  agent: 'Codex',
  paused: true,
  entries: [{ kind: 'user', text: 'Check form' }],
  report: 'flow',
  requires: [20],
  acceptance: [{ text: 'Verify keyboard', done: false }],
}
const launch = {
  origin: { source: 21, repo: 'local/example', reporter: 'Tester' },
  queueId: 21,
  access: 'read-only' as const,
  effort: 'medium' as const,
  prompt: 'Run the checks',
}
test('failed admission rolls back the pending session and leaves the queue intact', (t) => {
  const store = openStore('.', ':memory:')
  t.after(() => store.close())
  const parent = { ...queued, id: 20, requires: [], stage: 'Done' as const }
  const rows = [queued, parent]
  store.save({ key: 'tasks', value: rows })
  const revision = store.revision('tasks')
  store.start('duplicate', launch.access)
  assert.throws(
    () => store.start('duplicate', launch.access, launch),
    (error: unknown) => error instanceof Error && /unique/i.test(String(error.cause)),
  )
  assert.deepEqual(store.snapshot().tasks, rows)
  store.start('job', launch.access, launch)
  const tasks = store.snapshot().tasks as LocalState['tasks']
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].job, 'job')
  assert.deepEqual(tasks[0].requires, [20])
  assert.deepEqual(tasks[0].acceptance, queued.acceptance)
  assert.equal(tasks[0].report, 'flow')
  assert.equal(store.compareAndSave({ key: 'tasks', value: [parent] }, revision).phase, 'conflict')
  assert.equal(store.compareAndSave({ key: 'tasks', value: tasks }, revision).phase, 'saved')
  assert.equal(store.recover().find((j) => j.id === 'job')?.outcome, 'interrupted')
  assert.equal((store.snapshot().tasks as LocalState['tasks'])[0].job, 'job')
})

test('synchronous process launch failures stay inspectable without occupying a slot', (t) => {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const runner = supervisor('.', 'invalid\0binary', db)
  const input = { ...launch, queueId: undefined }
  const job = runner.start(input, 'failed', input)
  assert.equal(job.outcome, 'failed')
  assert.equal(runner.activeCount(), 0)
  assert.match(job.events[0], /Could not launch/)
  assert.equal((db.snapshot().tasks as LocalState['tasks'])[0].job, 'failed')
  assert.equal(runner.start(input, 'failed', input).outcome, 'failed')
})
