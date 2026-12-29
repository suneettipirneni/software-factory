import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFactory } from '../server/service.ts'
import type { LocalState } from '../shared/contracts.ts'

test('/api/state validates approval before both save paths and preserves revision conflicts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-approval-'))
  const old = process.env.FACTORY_DB
  process.env.FACTORY_DB = ':memory:'
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmdirSync(dir)
  })
  const service = await startFactory(dir, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  t.after(() => service.close())
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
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
  const requestId = crypto.randomUUID()
  const launch = await post('start', {
    requestId,
    origin: { repo, source: 147, reporter: 'Builder' },
    prompt: 'Check this component',
    access: 'read-only',
    effort: 'medium',
  })
  assert.equal(launch.status, 200, await launch.text())
  await (await post('events', { id: requestId })).text()
  const view = await post('state', {})
  const revision = JSON.parse(view.headers.get('X-Factory-Revisions')!).tasks || 'missing'
  const [session] = (await view.json()).tasks as LocalState['tasks']
  const approved = {
    ...session,
    stage: 'Done',
    decision: 'Approved',
    outcome: 'completed',
    following: false,
    acceptance: [{ text: 'Verified', done: true }],
    evidence: 'Fixture passed',
  }
  const save = (task: unknown, version?: string) =>
    post('state', { key: 'tasks', value: [task] }, version ? { 'X-Factory-Revision': version } : {})
  for (const version of [undefined, revision]) {
    const rejected = await save({ ...approved, evidence: ' ' }, version)
    assert.equal(rejected.status, 400, await rejected.text())
  }
  const unchanged = await post('state', {})
  assert.deepEqual((await unchanged.json()).tasks, [session])
  const accepted = await save(approved, revision)
  assert.equal(accepted.status, 200, await accepted.text())
  assert.equal((await save({ ...approved, evidence: '' }, revision)).status, 409)
  assert.equal((await save(approved, revision)).status, 200)
})
