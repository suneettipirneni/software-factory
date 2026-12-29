import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { openStore } from '../server/storage.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'
import type { LocalState, RecordItem } from '../shared/contracts.ts'

type Row = LocalState['tasks'][number]
const note: RecordItem = { id: 'a', kind: 'Knowledge', name: 'Policy', body: 'Check input' }
const { prompt, referenceReceipts } = composePrompt(
  'Ship',
  'Implement',
  { id: 'dev', kind: 'Agents', name: 'Dev', body: 'Build' },
  undefined,
  [note],
)
const launch = {
  origin: { source: 1, repo: 'web', reporter: 'Builder' },
  session: { title: 'Ship', references: ['a'], referenceReceipts },
  access: 'read-only' as const,
  effort: 'medium' as const,
  prompt,
}
function setup(t: TestContext) {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  db.save({ key: 'library', value: [note] })
  const save = (...value: Row[]) =>
    db.compareAndSave({ key: 'tasks', value }, db.revision('tasks')).phase
  const snapshot = () => db.snapshot().tasks![0]
  return { db, save, snapshot }
}
function mutations(row: Row): Row[] {
  return [
    { ...row, entries: [{ kind: 'user', text: 'Different prompt' }, ...row.entries.slice(1)] },
    { ...row, entries: [{ kind: 'assistant', text: prompt }, ...row.entries.slice(1)] },
    { ...row, referenceReceipts: undefined },
    { ...row, references: ['other'] },
    { ...row, referenceReceipts: referenceReceipts.map((r) => ({ ...r, version: 9 })) },
    { ...row, base: 0 },
  ]
}
test('same request ID reattaches but cannot acknowledge a changed prompt or receipts', (t) => {
  const { db, save, snapshot } = setup(t)
  const runner = supervisor('.', 'invalid\0binary', db)
  const job = runner.start(launch, 'first', launch)
  const original = snapshot()
  db.save({ key: 'library', value: [] })
  const changed = { ...launch, prompt: 'Different prompt', session: { title: 'Ship' } }
  assert.equal(runner.start(changed, 'first', changed).id, job.id)
  assert.deepEqual(snapshot(), original)
  for (const forged of mutations(original)) {
    assert.equal(save(forged), 'conflict')
    assert.deepEqual(snapshot(), original)
  }
  assert.equal(
    save({ ...original, entries: [...original.entries, { kind: 'assistant', text: 'Recovered' }] }),
    'saved',
  )
  runner.close()
})
test('continuation discards injected reference context and protects both original and resumed prompts', (t) => {
  const { db, save, snapshot } = setup(t)
  db.start('first', launch.access, launch)
  db.append('first', 0, '{"type":"turn.completed"}', 'thread', 'completed')
  const original = snapshot()
  assert.equal(
    save({ ...original, entries: [...original.entries, { kind: 'assistant', text: 'Result' }] }),
    'saved',
  )
  db.save({ key: 'library', value: [] })
  db.start('second', launch.access, {
    ...launch,
    id: 'first',
    prompt: 'Next',
    session: { title: 'Other', references: ['fake'], referenceReceipts: [] },
  })
  const follow = snapshot()
  assert.deepEqual(follow.referenceReceipts, original.referenceReceipts)
  assert.deepEqual(follow.references, original.references)
  assert.equal(follow.entries[2].text, 'Next')
  for (const forged of [...mutations(follow), { ...follow, entries: follow.entries.slice(0, 2) }])
    assert.equal(save(forged), 'conflict')
  assert.equal(
    save({ ...follow, entries: [...follow.entries, { kind: 'user', text: 'Steering' }] }),
    'saved',
  )
})
test('acknowledged evidence cannot be replaced by a later state write or raw save', (t) => {
  const { db, save, snapshot } = setup(t)
  db.start('first', launch.access, launch)
  const original = snapshot()
  assert.equal(save(original), 'saved')
  for (const forged of mutations(original)) {
    assert.equal(save(forged), 'conflict')
    assert.throws(() => db.save({ key: 'tasks', value: [forged] }), /evidence/)
    assert.deepEqual(snapshot(), original)
  }
  assert.equal(
    save({
      ...original,
      title: 'Renamed',
      entries: [...original.entries, { kind: 'assistant', text: 'Updated' }],
    }),
    'saved',
  )
})

test('removing and re-importing a new delivery cannot reset its admitted evidence', (t) => {
  const { db, save, snapshot } = setup(t)
  db.start('first', launch.access, launch)
  const original = snapshot()
  assert.equal(save(original), 'saved')
  assert.equal(save(), 'saved')
  for (const forged of mutations(original)) assert.equal(save(forged), 'conflict')
  assert.equal(save(original), 'saved')
})
test('legacy imports, journal reconstruction and empty receipt normalization survive unrelated saves', (t) => {
  const { db, save, snapshot } = setup(t)
  const legacy: Row = {
    id: 7,
    job: 'legacy',
    source: 'Codex',
    title: 'Import',
    repo: 'web',
    branch: 'main',
    seconds: 0,
    stage: 'Review',
    agent: 'Codex',
    entries: [{ kind: 'user', text: 'Imported' }],
  }
  db.save({ key: 'tasks', value: [legacy] })
  assert.equal(
    save({
      ...legacy,
      references: [],
      referenceReceipts: [],
      entries: [...legacy.entries, { kind: 'assistant', text: 'Recovered' }],
    }),
    'saved',
  )
  db.start('first', launch.access, { ...launch, session: undefined })
  const original = snapshot()
  assert.equal(save({ ...original, references: [], referenceReceipts: [] }, legacy), 'saved')
  assert.equal(save({ ...original, referenceReceipts }, legacy), 'conflict')
})
