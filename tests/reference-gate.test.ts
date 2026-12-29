import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import test, { type TestContext } from 'node:test'
import { supervisor } from '../server/codex/supervisor.ts'
import { openStore } from '../server/storage.ts'
import { startRequest, type RecordItem, type LocalState } from '../shared/contracts.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'

const agent: RecordItem = { kind: 'Agents', id: 'builder', name: 'Builder', body: 'Run checks' }
const shared: RecordItem = { kind: 'Knowledge', id: 'shared', name: 'Shared', body: 'Shared rules' }
const scoped: RecordItem = {
  kind: 'Knowledge',
  id: 'team',
  repo: 'web',
  name: 'Project 🌎',
  body: '\r\n🧰 Verify\r\n',
  savedAt: 30,
  history: [{ name: 'Project', body: 'Old', savedAt: 10 }],
}
function preview(notes = [scoped, shared]) {
  const { prompt, referenceReceipts } = composePrompt(
    'Ship 🏗',
    'Check access',
    agent,
    undefined,
    notes,
  )
  return {
    prompt,
    origin: { source: 41, repo: 'web', reporter: 'Builder' },
    session: { title: 'Ship', references: notes.map((n) => n.id), referenceReceipts },
    effort: 'medium' as const,
    access: 'read-only' as const,
  }
}
function fixture(t: TestContext) {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  const library = (value: RecordItem[]) => db.save({ key: 'library', value })
  library([shared, agent, scoped])
  return { db, library }
}

test('bind scoped and shared revisions in selection order using raw UTF-16 prompt offsets', (t) => {
  const { db } = fixture(t)
  const input = startRequest.parse(preview())
  db.start('job', input.access, input)
  const row = db.snapshot().tasks![0]
  assert.deepEqual(row.references, ['team', 'shared'])
  assert.deepEqual(
    row.referenceReceipts?.map((r) => r.version),
    [2, 1],
  )
  assert.deepEqual(
    row.referenceReceipts?.map((r) => row.entries[0].text.slice(r.start, r.end)),
    [scoped.body, shared.body],
  )
})

test('stale or ambiguous selections fail before spawn and leave no admission, job or events', (t) => {
  const { db, library } = fixture(t)
  const runner = supervisor('.', 'never-start', db)
  const spawn = t.mock.method(childProcess, 'spawn', () => {
    throw Error('unexpected subprocess')
  })
  syncBuiltinESMExports()
  t.after(() => {
    spawn.mock.restore()
    syncBuiltinESMExports()
  })
  const input = preview([scoped])
  for (const records of [
    [],
    [scoped, scoped],
    [scoped, { ...agent, id: scoped.id }],
    [{ ...scoped, kind: 'Agents' as const }],
    [{ ...scoped, repo: 'other' }],
    [{ ...scoped, repo: undefined }],
    [{ ...scoped, name: 'Rename' }],
    [{ ...scoped, savedAt: 31 }],
    [{ ...scoped, history: [] }],
    [{ ...scoped, body: 'silently overwritten' }],
  ]) {
    library(records)
    assert.throws(() => runner.start(input, 'job', input), /Knowledge/)
    assert.equal(db.find('job'), undefined)
    assert.deepEqual(db.events('job'), [])
    assert.equal(db.snapshot().tasks, undefined)
  }
  assert.equal(spawn.mock.callCount(), 0)
  assert.equal(runner.activeCount(), 0)
  runner.close()
  library([scoped])
  db.start('job', input.access, input)
  assert.equal(db.snapshot().tasks![0].job, 'job')
})

test('receipt count, unique IDs, scope, metadata, header and bounded non-overlapping spans are mandatory', (t) => {
  const { db, library } = fixture(t)
  const input = preview()
  const [a, b] = input.session.referenceReceipts
  for (const session of [
    { title: 'Ship', references: ['shared'] },
    { title: 'Ship', referenceReceipts: [a] },
    { ...input.session, references: ['team', 'team'], referenceReceipts: [a, a] },
    { ...input.session, references: ['shared', 'team'] },
    { ...input.session, references: ['shared', 'team'], referenceReceipts: [b, a] },
    { ...input.session, referenceReceipts: [a, a] },
    ...[
      { version: 1 },
      { repo: undefined },
      { savedAt: undefined },
      { start: -1 },
      { start: a.start + 1 },
      { start: a.start + 0.5 },
      { end: input.prompt.length + 1 },
      { end: a.start },
    ].map((patch) => ({ ...input.session, referenceReceipts: [{ ...a, ...patch }, b] })),
  ])
    assert.throws(() => db.start('job', input.access, { ...input, session }), /Knowledge/)
  for (const prompt of [
    input.prompt.replace('v2', 'v1'),
    input.prompt.replace('🧰 Verify', '🧰 VERIFY'),
    input.prompt.replace('🏗', 'X'),
  ])
    assert.throws(() => db.start('job', input.access, { ...input, prompt }), /Knowledge/)
  assert.throws(() => db.start('job', input.access, { ...input, origin: undefined }), /Knowledge/)
  const other = { ...scoped, repo: 'other' }
  library([other])
  assert.throws(() => db.start('job', input.access, preview([other])), /Knowledge/)
  assert.equal(db.find('job'), undefined)
})

test('queued selection may change or be cleared but stale evidence leaves the queue intact', (t) => {
  const { db, library } = fixture(t)
  const queued: LocalState['tasks'][number] = {
    id: 41,
    repo: 'web',
    branch: 'main',
    stage: 'Queued',
    source: 'Local',
    agent: 'Codex',
    seconds: 0,
    entries: [],
    references: ['shared'],
    title: 'Ship',
  }
  const rows = [queued, { ...queued, id: 42 }]
  db.save({ key: 'tasks', value: rows })
  const input = { ...preview([scoped]), queueId: 41 }
  library([shared])
  assert.throws(() => db.start('job', input.access, input), /Knowledge/)
  assert.deepEqual(db.snapshot().tasks, rows)
  db.start('job', input.access, { ...preview([]), queueId: 41 })
  assert.deepEqual(db.snapshot().tasks![0].references, [])
  library([scoped])
  db.start('changed', input.access, {
    ...input,
    queueId: 42,
    origin: { ...input.origin, source: 42 },
    prompt: input.prompt + '\n\nApproved prerequisites.',
  })
  const changed = db.snapshot().tasks!.find((row) => row.id === 42)!
  assert.deepEqual(changed.references, ['team'])
  assert.deepEqual(changed.referenceReceipts, input.session.referenceReceipts)
})

test('empty legacy launches and established follow-ups skip the current library', (t) => {
  const { db, library } = fixture(t)
  const original = preview([scoped])
  db.start('first', original.access, original)
  db.append('first', 0, '{"type":"turn.completed"}', 'thread', 'completed')
  const tasks = db.snapshot().tasks!
  db.compareAndSave({ key: 'tasks', value: tasks }, db.revision('tasks'))
  library([])
  db.start('second', original.access, { ...original, id: 'first', prompt: 'Follow up' })
  const follow = db.snapshot().tasks![0]
  assert.equal(follow.entries[0].text, original.prompt)
  assert.equal(follow.referenceReceipts?.[0].version, 2)
  db.start('empty', original.access, { ...original, origin: undefined, session: undefined })
  assert.equal(db.find('empty')?.outcome, 'running')
})
