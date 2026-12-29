import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { startFactory } from '../server/service.ts'
import type { LocalState } from '../shared/contracts.ts'
import { delegate } from '../src/team/delegate.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'

test('a delegated reply survives a lost launch response and restart without dispatching twice', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-delegation-'))
  const file = join(dir, 'journal.sqlite')
  const previous = process.env.FACTORY_DB
  process.env.FACTORY_DB = file
  const start = () =>
    startFactory(dir, 0, resolve('dist'), resolve('tests/fixtures/codex'), 0, join(dir, 'trees'))
  let service: Awaited<ReturnType<typeof start>>
  t.after(() => {
    service?.close()
    if (previous === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = previous
    rmSync(dir, { recursive: true, force: true })
  })
  service = await start()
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
      signal: AbortSignal.timeout(10000),
    })
  const info = await post('info', {})
  assert.equal(info.status, 200)
  const { project: repo } = await info.json()
  const root = {
    repo,
    id: 'thread',
    channel: 'review',
    author: 'You',
    created: 1,
    body: 'Investigate the cache.',
  }
  const reply = {
    ...root,
    id: 'reply',
    parent: root.id,
    author: 'Reviewer',
    created: 2,
    body: 'Check the cache key.',
  }
  const foreign = { ...reply, repo: 'another-project', body: 'Unrelated work.' }
  const posts = [foreign, root, reply]
  async function saveTeam(value: LocalState['team']) {
    const res = await post('state', { key: 'team', value })
    assert.equal(res.status, 200, await res.text())
  }
  await saveTeam(posts)
  const { title, instructions, delegation } = delegate(reply, [root, reply], posts)
  const agent = {
    kind: 'Agents' as const,
    id: 'builder',
    name: 'Builder',
    body: 'Review the code.',
  }
  const launch = {
    requestId: crypto.randomUUID(),
    origin: { repo, source: 147, reporter: agent.name },
    session: { title, instructions, delegation },
    prompt: composePrompt(title, instructions, agent).prompt,
    access: 'read-only',
    effort: 'medium',
  }
  function checkJournal(phase: 'pending' | 'acknowledged') {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      const jobs = db.prepare('SELECT id, outcome FROM jobs').all()
      assert.equal(jobs.length, 1)
      assert.equal(jobs[0].id, launch.requestId)
      assert.equal(jobs[0].outcome, 'completed')
      const pending = db.prepare('SELECT job FROM session_admissions').all()
      assert.deepEqual(
        pending.map((row) => row.job),
        phase === 'pending' ? [launch.requestId] : [],
      )
    } finally {
      db.close()
    }
  }

  // Discard the response without reading its job ID or acknowledging the task.
  const response = await post('start', launch)
  assert.equal(response.status, 200)
  await response.body?.cancel()
  const events = await post('events', { id: launch.requestId })
  assert.match(await events.text(), /Factory.*ready/)
  service.close()
  checkJournal('pending')
  service = await start()

  const state = await post('state', {})
  assert.equal(state.status, 200)
  const { tasks, team }: LocalState = await state.json()
  assert.deepEqual(team, posts)
  assert.equal(tasks.length, 1)
  const [task] = tasks
  assert.equal(task.job, launch.requestId)
  assert.equal(task.id, launch.origin.source)
  assert.equal(task.repo, repo)
  assert.deepEqual(task.delegation, {
    kind: 'post',
    repo,
    root: root.id,
    selected: reply.id,
    channel: reply.channel,
    created: reply.created,
    author: reply.author,
    excerpt: reply.body,
  })
  assert.equal(task.entries[0].text, launch.prompt)
  assert.ok(!task.entries[0].text.includes(foreign.body))

  // Historical receipts remain valid even when the source is no longer current.
  await saveTeam([foreign, root, { ...reply, body: 'Check the expiry instead.' }])
  const replay = await post('start', launch)
  assert.equal(replay.status, 200)
  assert.equal((await replay.json()).id, launch.requestId)
  checkJournal('pending')
  const revision = JSON.parse(state.headers.get('X-Factory-Revisions')!).tasks ?? 'missing'
  const ack = await post(
    'state',
    { key: 'tasks', value: tasks },
    { 'X-Factory-Revision': revision },
  )
  assert.equal(ack.status, 200, await ack.text())
  checkJournal('acknowledged')

  const fresh = await post('start', {
    ...launch,
    requestId: crypto.randomUUID(),
    origin: { ...launch.origin, source: 148 },
  })
  assert.equal(fresh.status, 400)
  assert.match((await fresh.json()).error, /Team message changed/)
  checkJournal('acknowledged')
})
