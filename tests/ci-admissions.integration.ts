import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { openStore } from '../server/storage.ts'
import { launchDigest } from '../server/db/admissions.ts'
import { revisionOf } from '../server/revisions.ts'
import type { LocalState } from '../shared/contracts.ts'
import { investigationContext } from '../shared/ciInvestigation.ts'

type Row = LocalState['tasks'][number]
const investigation = {
  topic: {
    repo: 'acme/web',
    run: 91,
    attempt: 2,
    head: 'a'.repeat(40),
    name: 'Checks',
    headBranch: 'main',
    jobs: [8, 9].map((id) => ({
      id,
      name: 'Build ' + id,
      conclusion: 'failure',
      steps: [],
      omitted: 0,
    })),
  },
  order: [9, 8],
  partial: false,
}
const changed = { ...investigation, topic: { ...investigation.topic, attempt: 3 } }
const context = investigationContext(investigation)
const original = 'Inspect failures\n\n' + context
const instructions = 'Check locally first\n\n' + context
const queued: Row = {
  id: 1,
  repo: 'web',
  title: 'Inspect CI',
  branch: 'web',
  seconds: 0,
  source: 'Local',
  stage: 'Queued',
  agent: 'Codex',
  dispatchId: crypto.randomUUID(),
  investigation,
  instructions: original,
  entries: [{ kind: 'user', text: original }],
}
const launch = {
  origin: { source: 1, repo: 'web', reporter: 'Tester' },
  prompt: instructions,
  access: 'read-only' as const,
  effort: 'medium' as const,
  session: { title: 'Inspect CI', instructions, investigation },
}
function setup(t: TestContext) {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const save = (...value: Row[]) =>
    db.compareAndSave({ key: 'tasks', value }, db.revision('tasks')).phase
  const snapshot = () => db.snapshot().tasks![0]
  function reject(row: Row) {
    const before = snapshot()
    assert.equal(save(row), 'conflict')
    assert.throws(() => db.save({ key: 'tasks', value: [row] }), /evidence/)
    assert.deepEqual(snapshot(), before)
  }
  return { db, save, snapshot, reject }
}

test('queued CI pins survive raw writes and launch edits, rejecting changed or stripped submissions', (t) => {
  const { db, save, reject, snapshot } = setup(t)
  assert.equal(save(queued), 'saved')
  for (const pin of [
    undefined,
    changed,
    { ...investigation, order: [8, 9] },
    { ...investigation, partial: true },
  ]) {
    reject({ ...queued, investigation: pin })
    assert.throws(
      () =>
        db.start('first', launch.access, {
          ...launch,
          queueId: 1,
          session: { ...launch.session, investigation: pin },
        }),
      /queued CI/,
    )
    assert.equal(db.find('first'), undefined)
  }
  reject({ ...queued, instructions: 'Different' })
  reject({ ...queued, entries: [{ kind: 'user', text: 'Different' }] })
  reject({ ...queued, repo: 'other' })
  reject({ ...queued, dispatchId: crypto.randomUUID() })
  reject({ ...queued, job: 'unknown', source: 'Codex', stage: 'Planning' })
  assert.equal(save({ ...queued, title: 'Renamed' }), 'saved')
  db.start('first', launch.access, { ...launch, queueId: 1 })
  const row = snapshot()
  assert.deepEqual(row.investigation, investigation)
  assert.equal(row.instructions, launch.session.instructions)
  reject({ ...row, instructions: queued.instructions })
  assert.equal(save(row), 'saved')
})

test('archiving a queue preserves its pin and cannot reopen it under another attempt', (t) => {
  const { save, reject } = setup(t)
  assert.equal(save(queued), 'saved')
  assert.equal(save({ ...queued, stage: 'Done' }), 'saved')
  reject({ ...queued, investigation: changed })
  reject({ ...queued, stage: 'Done', investigation: undefined })
})

test('a plain queue cannot acquire a pin via launch, state write or acknowledgement', (t) => {
  const { db, save, reject, snapshot } = setup(t)
  assert.equal(save({ ...queued, investigation: undefined }), 'saved')
  reject(queued)
  assert.throws(() => db.start('first', launch.access, { ...launch, queueId: 1 }), /queued CI/)
  db.start('first', launch.access, { ...launch, queueId: 1, session: { title: 'Unpinned' } })
  const row = snapshot()
  assert.equal(launchDigest(row), revisionOf([[], [], 1, [[0, launch.prompt]]]))
  reject({ ...row, investigation })
  assert.equal(save(row), 'saved')
  reject({ ...row, investigation })
  assert.equal(save({ ...row, instructions: 'Editable legacy context' }), 'saved')
})

test('admitted pin and operator instructions are durable before and after acknowledgement and reimport', (t) => {
  const { db, save, reject, snapshot } = setup(t)
  db.start('first', launch.access, launch)
  const row = snapshot()
  const mutations = [
    { ...row, investigation: undefined },
    { ...row, investigation: changed },
    { ...row, investigation: { ...investigation, order: [8, 9] } },
    { ...row, instructions: 'Different' },
    { ...row, instructions: undefined },
  ]
  for (const forged of mutations) reject(forged)
  assert.equal(save(row), 'saved')
  for (const forged of mutations) reject(forged)
  assert.equal(save(), 'saved')
  for (const forged of mutations) assert.equal(save(forged), 'conflict')
  const { topic, order, partial } = investigation
  assert.equal(save({ ...row, investigation: { partial, order, topic } }), 'saved')
})

test('follow-ups inherit the original investigation and instructions despite replacement context', (t) => {
  const { db, save, reject, snapshot } = setup(t)
  db.start('first', launch.access, launch)
  db.append('first', 0, '{"type":"turn.completed"}', 'thread', 'completed')
  assert.equal(save(snapshot()), 'saved')
  db.start('next', launch.access, {
    ...launch,
    id: 'first',
    prompt: 'Explain',
    session: { title: 'Next', instructions: 'Other', investigation: changed },
  })
  const next = snapshot()
  assert.deepEqual(next.investigation, investigation)
  assert.equal(next.instructions, launch.session.instructions)
  assert.equal(next.entries.at(-1)?.text, 'Explain')
  reject({ ...next, handoff: { topic: 'different' } })
  reject({ ...next, investigation: changed })
  assert.equal(save(next), 'saved')
  reject({ ...next, instructions: 'Explain' })
})
