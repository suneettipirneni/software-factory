import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import test from 'node:test'
import { startFactory } from '../server/service.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

test('draft launch rejects delayed, detached and edited requests, then replays once across service restart', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-draft-http-'))
  const file = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(root, 'state.sqlite')
  const boot = () => startFactory(root, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  let server = await boot()
  t.after(() => {
    server.close()
    if (file === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = file
    rmSync(root, { recursive: true, force: true })
  })
  async function post(path: string, body: unknown, status = 200) {
    const response = await fetch(server.url + '/api/' + path, {
      method: 'POST',
      headers: { Origin: server.url, 'Content-Type': 'application/json', 'X-Factory': '1' },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, status, JSON.stringify(result).slice(0, 250))
    return result
  }
  const { project: repo } = await post('info', {})
  const team = freezeTeam(standard, [])
  team.steps.shift()
  const input = {
    repo,
    title: 'Saved',
    instructions: 'Check the cost',
    checks: ['No errors'],
    budget: 1,
    pipeline: team,
    write: false,
    reviewBuilders: true,
  }
  const id = crypto.randomUUID()
  const save = { action: 'save', id, input }
  const [draft] = await post('goal-drafts', save)
  const start = { action: 'start', requestId: id, input, draftRevision: draft.revision }
  await post('goals', { ...start, draftRevision: undefined }, 400)
  await post('goals', { ...start, input: { ...input, write: true } }, 400)
  await post('goals', { ...start, requestId: undefined }, 400)
  const revised = { ...input, title: 'Revised' }
  const [changed] = await post('goal-drafts', { ...save, input: revised, revision: draft.revision })
  await post('goals', start, 400)
  await post('goals', { ...start, input: revised }, 400)
  await post('goal-drafts', { action: 'discard', id, revision: draft.revision }, 400)
  assert.deepEqual(await post('goals', { action: 'list' }), [])
  const launch = { ...start, input: revised, draftRevision: changed.revision }
  const [goal] = await post('goals', launch)
  assert.equal(goal.status, 'paused')
  assert.equal(goal.steps.length, 0)
  assert.equal(goal.requestId, id)
  assert.deepEqual(await post('goal-drafts', { action: 'list' }), [])
  server.close()
  server = await boot()
  const rows = await post('goals', launch)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].proposal.id, goal.proposal.id)
  await post('goals', { ...launch, input: { ...revised, write: true } }, 400)
  await post('goal-drafts', save, 400)
  const second = crypto.randomUUID()
  const [deleted] = await post('goal-drafts', { ...save, id: second })
  await post('goal-drafts', { action: 'discard', id: second, revision: deleted.revision })
  await post('goals', { ...start, requestId: second, draftRevision: deleted.revision }, 400)
  await post('goals', { ...start, requestId: second, draftRevision: undefined }, 400)
  assert.equal((await post('goals', { action: 'list' })).length, 1)
})
