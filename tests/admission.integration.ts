import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFactory } from '../server/service.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'
import type { LocalState } from '../shared/contracts.ts'

test('admitted runs survive a lost window before the first task write', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-admission-'))
  const saved = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(dir, 'factory.sqlite')
  const start = () => startFactory(dir, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  let service = await start()
  t.after(() => {
    service.close()
    if (saved === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = saved
    rmSync(dir, { force: true, recursive: true })
  })
  const post = (path: string, body: unknown, headers = {}) =>
    fetch(service.url + '/api/' + path, {
      method: 'POST',
      headers: {
        Origin: service.url,
        'Content-Type': 'application/json',
        'X-Factory': '1',
        ...headers,
      },
      body: JSON.stringify(body),
    })
  const { project: repo } = await (await post('info', {})).json()
  async function view() {
    const response = await post('state', {})
    const rows = (await response.json()).tasks as LocalState['tasks'] | undefined
    const version = JSON.parse(response.headers.get('X-Factory-Revisions')!).tasks || 'missing'
    return { rows: rows || [], version }
  }
  const note = {
    kind: 'Knowledge' as const,
    id: 'ref-1',
    repo,
    name: 'Layout',
    savedAt: 123,
    body: 'Check keyboard access.',
  }
  const { prompt, referenceReceipts } = composePrompt(
    'Audit form',
    'Check this component',
    { kind: 'Agents', id: 'builder', name: 'Builder', body: 'Review' },
    undefined,
    [note],
  )
  const library = (value: LocalState['library']) => post('state', { key: 'library', value })
  assert.equal((await library([note])).status, 200)
  const launch = {
    requestId: crypto.randomUUID(),
    origin: { repo, source: 147, reporter: 'Builder' },
    session: {
      title: 'Audit form',
      profileId: 'builder',
      instructions: 'Review',
      references: ['ref-1'],
      referenceReceipts,
    },
    prompt,
    access: 'read-only',
    effort: 'medium',
  }
  assert.equal((await library([{ ...note, body: 'Updated in another window' }])).status, 200)
  const stale = await post('start', launch)
  assert.equal(stale.status, 400)
  assert.match((await stale.json()).error, /Knowledge/)
  assert.deepEqual((await view()).rows, [])
  assert.equal((await library([note])).status, 200)
  const response = await post('start', launch)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).id, launch.requestId)
  // Simulate closing the renderer before it sees the HTTP response.
  const first = await view()
  assert.equal(first.rows[0]?.job, launch.requestId)
  assert.equal(first.rows[0].entries[0].text, launch.prompt)

  assert.equal(first.rows[0].title, 'Audit form')
  assert.deepEqual(first.rows[0].references, ['ref-1'])
  assert.deepEqual(first.rows[0].referenceReceipts, referenceReceipts)
  assert.equal(first.rows[0].following, true)
  const save = (value: LocalState['tasks'], version: string) =>
    post('state', { key: 'tasks', value }, { 'X-Factory-Revision': version })
  const competing = { ...launch, requestId: crypto.randomUUID() }
  assert.equal((await post('start', competing)).status, 400)
  // A lost launch response attaches to the accepted job even after deletion.
  assert.equal((await library([])).status, 200)
  assert.equal((await post('start', launch)).status, 200)
  for (const changed of [
    { prompt: 'Different work' },
    { access: 'workspace-write' },
    { session: { ...launch.session, references: [], referenceReceipts: [] } },
    { origin: undefined, session: undefined },
  ]) {
    const rejected = await post('start', { ...launch, ...changed })
    assert.equal(rejected.status, 400)
    assert.match((await rejected.json()).error, /request ID/)
  }
  assert.equal(
    (await save([{ ...first.rows[0], job: competing.requestId }], first.version)).status,
    409,
  )
  // A second independent task can start before the first window writes back.
  const parallel = {
    ...launch,
    requestId: crypto.randomUUID(),
    origin: { ...launch.origin, source: 148 },
    session: undefined,
    prompt: 'Hold this run',
  }
  assert.equal((await post('start', parallel)).status, 200)
  const events = await (await post('events', { id: launch.requestId })).text()
  assert.match(events, /Factory.*ready/)
  const completed = {
    ...first.rows[0],
    following: false,
    stage: 'Review' as const,
    outcome: 'completed',
    decision: 'Changes requested',
    entries: [...first.rows[0].entries, { kind: 'assistant' as const, text: 'Factory ready' }],
  }
  assert.equal((await save([completed], first.version)).status, 200)
  assert.equal((await post('start', launch)).status, 200)
  const savedView = await view()
  assert.equal(savedView.rows.length, 2)
  assert.equal(savedView.rows.find((row) => row.id === 147)?.following, false)
  assert.equal(savedView.rows.find((row) => row.id === 148)?.job, parallel.requestId)
  const followup = {
    ...launch,
    id: launch.requestId,
    requestId: crypto.randomUUID(),
    prompt: 'Cover the fallback',
    session: undefined,
  }
  assert.equal((await post('start', followup)).status, 200)
  await (await post('events', { id: followup.requestId })).text()
  service.close()
  service = await start()
  const restored = await view()
  assert.equal((await post('start', followup)).status, 200)
  assert.equal((await post('start', { ...followup, prompt: 'Changed follow-up' })).status, 400)
  assert.equal((await post('start', launch)).status, 400)
  const revision = restored.rows.find((row) => row.id === 147)!
  assert.equal(revision.job, followup.requestId)
  assert.equal(revision.base, 3)
  assert.deepEqual(revision.referenceReceipts, referenceReceipts)
  assert.equal(revision.decision, undefined)
  assert.deepEqual(
    revision.entries.map((e) => e.text),
    [launch.prompt, 'Factory ready', followup.prompt],
  )
  assert.equal(restored.rows.find((row) => row.id === 148)?.job, parallel.requestId)
  assert.match(await (await post('events', { id: followup.requestId })).text(), /Factory.*resumed/)
  assert.match(await (await post('events', { id: parallel.requestId })).text(), /stopped/)
  assert.equal((await save(restored.rows, restored.version)).status, 200)
  const after = await view()
  assert.equal(after.rows.length, 2)
  assert.equal((await save([], after.version)).status, 200)
  assert.equal(
    (await view()).rows.length,
    0,
    'acknowledged receipts must never resurrect removed sessions',
  )
})
