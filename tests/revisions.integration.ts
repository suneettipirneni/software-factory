import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { startFactory } from '../server/service.ts'
import { saveRecovery } from '../src/workspace/saveRecovery.ts'

test('tabs cannot clobber each other across retries, restart or a concurrent merge', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-revisions-'))
  const original = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(dir, 'state.sqlite')
  const open = () => startFactory(dir, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  let server = await open()
  t.after(() => {
    server.close()
    if (original === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = original
    rmSync(dir, { recursive: true, force: true })
  })
  const headers: Record<string, string> = {
    'X-Factory': '1',
    'Content-Type': 'application/json',
    'Sec-Fetch-Site': 'same-origin',
  }
  const post = (api: string, body: unknown, extra = {}) =>
    fetch(server.url + '/api/' + api, {
      method: 'POST',
      headers: { ...headers, Origin: server.url, ...extra },
      body: JSON.stringify(body),
    })
  headers['X-Factory-Root'] = (await (await post('info', {})).json()).rootPin
  const state = async () => (await post('state', {})).json()
  const tab = async () => {
    const r = await post('state', {})
    const client = saveRecovery((data, revision) =>
      post('state', data, { 'X-Factory-Revision': revision }),
    )
    client.hydrate(await r.json(), JSON.parse(r.headers.get('X-Factory-Revisions')!))
    return client
  }
  const a = await tab(),
    b = await tab()
  const labels = (...value: string[]) => ({ key: 'projects' as const, value })
  assert.equal((await post('state', labels('unguarded'))).status, 428)
  await a.save(labels('one'))
  assert.equal(
    (await post('state', labels('one'), { 'X-Factory-Revision': 'missing' })).status,
    200,
  )
  await b.save({ key: 'preferences', value: ['Office'] })
  server.close()
  server = await open()
  await assert.rejects(b.save(labels('two')), /newer version/)
  assert.deepEqual((await state()).projects, ['one'])
  const first = b.conflicts()[0]
  assert.deepEqual(first.plan, { phase: 'mergeable', local: 1, remote: 1, rows: ['one', 'two'] })
  await a.save(labels('one', 'three'))
  await assert.rejects(b.save(labels('one', 'two'), first), /newer version/)
  await assert.rejects(b.save(labels('one', 'two'), first), /latest conflict/)
  const second = b.conflicts()[0]
  assert.deepEqual(second.plan, {
    phase: 'mergeable',
    local: 1,
    remote: 2,
    rows: ['one', 'three', 'two'],
  })
  await b.save(labels('one', 'three', 'two'), second)
  assert.deepEqual(await state(), { projects: ['one', 'three', 'two'], preferences: ['Office'] })
  await assert.rejects(b.save(labels('two', 'four')), /newer version/)
  await a.save({ key: 'tasks', value: [] })
  const launch = await post(
    'start',
    { prompt: 'This stale request must never launch', access: 'read-only', effort: 'medium' },
    { 'X-Factory-Tasks': 'missing' },
  )
  assert.equal(launch.status, 400)
  assert.match((await launch.json()).error, /Sessions changed/)
})
