import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { startFactory } from '../server/service.ts'

test('missing Codex keeps local data available and retry never spends a turn', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-no-cli-'))
  const binary = join(root, 'unavailable')
  const prior = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(root, 'history.sqlite')
  writeFileSync(join(root, 'file.ts'), 'export const source = 1')
  const runner = await startFactory(root, 0, resolve('dist'), binary)
  t.after(() => {
    runner.close()
    if (prior === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = prior
    rmSync(root, { recursive: true, force: true })
  })
  const post = (api: string, body: unknown = {}) =>
    fetch(runner.url + '/api/' + api, {
      method: 'POST',
      headers: { Origin: runner.url, 'X-Factory': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  const offline = await (await post('info')).json()
  assert.equal(offline.runnerStatus.phase, 'unavailable')
  assert.ok(offline.rootPin)
  assert.equal((await post('state', { key: 'projects', value: ['draft'] })).status, 200)
  const files = await (await post('source')).json()
  assert.equal(files.files[0].path, 'file.ts')
  for (const [api, body] of [
    ['start', { prompt: 'Do not run' }],
    ['models', {}],
    ['goals', { action: 'start' }],
    ['goals', { action: 'resume' }],
  ] as const) {
    const response = await post(api, body)
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /not found/)
  }
  assert.deepEqual(await (await post('goals', { action: 'list' })).json(), [])
  symlinkSync(resolve('tests/fixtures/codex'), binary)
  const fresh = await (await post('info', { refresh: true })).json()
  assert.equal(fresh.runnerStatus.phase, 'ready')
  assert.equal(fresh.version, 'codex-cli test-fixture')
  assert.deepEqual((await (await post('state')).json()).projects, ['draft'])
  assert.equal((await (await post('projects', { action: 'list' })).json()).choices[0].active, 0)
  const launch = await post('start', { prompt: 'Test run', access: 'read-only', effort: 'medium' })
  assert.equal(launch.status, 200)
  const events = await post('events', await launch.json())
  assert.match(await events.text(), /completed/)
})
