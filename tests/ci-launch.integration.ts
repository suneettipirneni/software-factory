import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { startFactory } from '../server/service.ts'
import type { LocalState } from '../shared/contracts.ts'
import { changedRun, type WorkflowRun, type WorkflowSnapshot } from '../shared/github.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'
import { investigationDraft } from '../src/workspace/githubFailures.ts'

const run: WorkflowRun = {
  repo: 'org/site',
  run: 921,
  head: 'a'.repeat(40),
  attempt: 2,
  name: 'CI',
  headBranch: 'main',
  status: 'completed',
  conclusion: 'failure',
}
const snapshot: WorkflowSnapshot = {
  ...run,
  total: 2,
  jobs: [11, 12].map((id) => ({
    id,
    name: 'Test ' + id,
    status: 'completed',
    conclusion: 'failure',
    stepCount: 1,
    steps: [{ name: 'Verify', number: 1, status: 'completed', conclusion: 'failure' }],
  })),
}
const draft = investigationDraft(run, snapshot, snapshot, [12, 11])
const profile = { kind: 'Agents' as const, name: 'Tester', id: 'tester', body: 'Test locally.' }
const title = draft.title!
const instructions = 'Prioritize the regression.\n\n' + draft.instructions
const prompt = composePrompt(title, instructions, profile).prompt
const metadata = { repo: run.repo, workflow: { run: run.run, attempt: run.attempt } }
const jobs = { repo: run.repo, run: run.run, attempt: run.attempt, head: run.head }
type Rows = LocalState['tasks']

async function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-ci-launch-')))
  const previous = process.env.FACTORY_DB
  const file = join(dir, 'journal.sqlite')
  process.env.FACTORY_DB = file
  const reads: unknown[] = []
  const github = {
    workflow: async () => run,
    jobs: async () => snapshot,
  }
  async function read(cwd: string, body: unknown) {
    assert.equal(cwd, dir)
    reads.push(body)
    if (body && typeof body === 'object' && 'workflow' in body) {
      assert.deepEqual(body, metadata)
      return {
        repo: run.repo,
        runs: [await github.workflow()],
        issues: [],
        pulls: [],
        unavailable: [],
      }
    }
    assert.deepEqual(body, jobs)
    return github.jobs()
  }
  const start = () =>
    startFactory(
      dir,
      0,
      resolve('tests'),
      resolve('tests/fixtures/codex'),
      0,
      join(dir, 'trees'),
      read,
    )
  let service: Awaited<ReturnType<typeof start>>
  t.after(() => {
    service?.close()
    if (previous === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = previous
    rmSync(dir, { recursive: true, force: true })
  })
  service = await start()
  async function restart() {
    service.close()
    service = await start()
  }
  const post = (path: string, body: unknown, headers = {}) =>
    fetch(service.url + '/api/' + path, {
      method: 'POST',
      headers: {
        // The verification barrier holds one request open across multiple sibling calls.
        // Avoid reusing idle sockets after a slow fixture process starts on CI.
        Connection: 'close',
        Origin: service.url,
        'Content-Type': 'application/json',
        'X-Factory': '1',
        ...headers,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    })
  const { project: repo } = await (await post('info', {})).json()
  const launch = {
    requestId: crypto.randomUUID(),
    origin: { repo, source: 147, reporter: profile.name },
    access: 'read-only',
    effort: 'medium',
    session: { title, instructions, investigation: draft.investigation },
    prompt,
  }
  const queue: Rows[number] = {
    id: 147,
    repo,
    branch: repo,
    title,
    stage: 'Queued',
    source: 'Local',
    agent: 'Codex',
    dispatchId: launch.requestId,
    investigation: draft.investigation,
    instructions: draft.instructions,
    seconds: 0,
    entries: [{ kind: 'user', text: composePrompt(title, draft.instructions, profile).prompt }],
  }
  async function state() {
    const response = await post('state', {})
    assert.equal(response.status, 200)
    const tasks: Rows = (await response.json()).tasks ?? []
    const version = JSON.parse(response.headers.get('X-Factory-Revisions')!).tasks || 'missing'
    return { tasks, version }
  }
  async function save(value: Rows) {
    const res = await post(
      'state',
      { key: 'tasks', value },
      { 'X-Factory-Revision': (await state()).version },
    )
    assert.equal(res.status, 200, await res.text())
  }
  async function reject(body: unknown, message: RegExp) {
    const res = await post('start', body)
    const text = await res.text()
    assert.equal(res.status, 400, text)
    assert.match(JSON.parse(text).error, message)
  }
  function count() {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return db.prepare('SELECT count(*) AS n FROM jobs').get()!.n
    } finally {
      db.close()
    }
  }
  async function accepted(body: typeof launch) {
    const response = await post('start', body)
    const text = await response.text()
    assert.equal(response.status, 200, text)
    assert.equal(JSON.parse(text).id, body.requestId)
  }
  async function completed() {
    const response = await post('events', { id: launch.requestId })
    assert.match(await response.text(), /Factory.*ready/)
  }
  return {
    github,
    reads,
    launch,
    queue,
    post,
    state,
    save,
    reject,
    count,
    accepted,
    completed,
    restart,
  }
}

test('verified immediate launch survives a lost response and restart without fresh reads or another job', async (t) => {
  const f = await fixture(t)
  await f.accepted(f.launch)
  await f.completed()
  assert.deepEqual(f.reads, [metadata, jobs])
  await f.restart()
  f.github.workflow = async () => {
    throw Error('offline')
  }
  await f.accepted(f.launch)
  const { tasks } = await f.state()
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].job, f.launch.requestId)
  assert.deepEqual(tasks[0].investigation, draft.investigation)
  assert.equal(tasks[0].instructions, instructions)
  assert.equal(tasks[0].entries[0].text, prompt)
  await f.save(tasks)
  await f.reject({ ...f.launch, session: { title, instructions } }, /request ID/)
  await f.accepted(f.launch)
  assert.equal(f.count(), 1)
  const other = {
    ...f.launch,
    origin: { ...f.launch.origin, source: 148 },
    requestId: crypto.randomUUID(),
    session: undefined,
    prompt: 'Unrelated task',
  }
  const response = await f.post('start', other)
  assert.equal(response.status, 200, await response.text())
  assert.equal(f.count(), 2)
  assert.deepEqual(f.reads, [metadata, jobs])
})

test('verification refuses stale attempts, changed steps, mismatched prompts and read failures before dispatch', async (t) => {
  const f = await fixture(t)
  await f.reject({ ...f.launch, prompt: 'Other task' }, /prompt/)
  await f.reject(
    { ...f.launch, session: { ...f.launch.session, instructions: 'Other task' } },
    /selection/,
  )
  assert.deepEqual(f.reads, [])
  f.github.workflow = async () => ({ ...run, attempt: 3 })
  await f.reject(f.launch, /changed/)
  f.github.workflow = async () => {
    throw Error(changedRun)
  }
  await f.reject(f.launch, /changed/)
  f.github.workflow = async () => run
  f.github.jobs = async () => {
    const changed = structuredClone(snapshot)
    changed.jobs[1].steps[0].name = 'A different test'
    return changed
  }
  await f.reject(f.launch, /changed/)
  f.github.jobs = async () => {
    throw Error('private details')
  }
  await f.reject(f.launch, /Could not verify CI/)
  assert.deepEqual(f.reads, [metadata, metadata, metadata, jobs, metadata, jobs])
  assert.equal(f.count(), 0)
  assert.deepEqual((await f.state()).tasks, [])
})

test('queued investigation preserves the pin, permits edited instructions and reattaches after acknowledgement', async (t) => {
  const f = await fixture(t)
  await f.save([f.queue])
  const body = { ...f.launch, queueId: f.queue.id }
  await f.reject({ ...body, session: { title, instructions } }, /queued CI/)
  await f.reject(
    {
      ...body,
      session: { ...body.session, investigation: { ...draft.investigation, order: [11, 12] } },
    },
    /queued CI/,
  )
  assert.deepEqual(f.reads, [])
  assert.equal(f.count(), 0)
  await f.accepted(body)
  await f.completed()
  const { tasks } = await f.state()
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].id, f.queue.id)
  assert.equal(tasks[0].instructions, instructions)
  assert.deepEqual(tasks[0].investigation, f.queue.investigation)
  await f.save(tasks)
  await f.restart()
  await f.accepted(body)
  assert.equal(f.count(), 1)
  assert.deepEqual(f.reads, [metadata, jobs])
})

async function duringVerification(
  f: Awaited<ReturnType<typeof fixture>>,
  during: () => Promise<void>,
  mode: 'queued' | 'immediate' | 'failed-read' = 'queued',
) {
  function barrier() {
    let resolve!: () => void
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    return { resolve, promise }
  }
  const reading = barrier()
  const release = barrier()
  f.github.jobs = async () => {
    f.github.jobs = async () => snapshot
    reading.resolve()
    await release.promise
    if (mode === 'failed-read') throw Error(changedRun)
    return snapshot
  }
  const body = mode === 'immediate' ? f.launch : { ...f.launch, queueId: f.queue.id }
  const pending = f.post('start', body, { 'X-Factory-Tasks': (await f.state()).version })
  try {
    await Promise.race([
      reading.promise,
      pending.then((r) => assert.fail('Unexpected early response ' + r.status)),
    ])
    await during()
  } finally {
    release.resolve()
  }
  return pending
}

test('archiving a queued session during the last GitHub read cancels its launch', async (t) => {
  const f = await fixture(t)
  await f.save([f.queue])
  const res = await duringVerification(f, () => f.save([{ ...f.queue, stage: 'Done' }]))
  assert.equal(res.status, 400)
  assert.match((await res.json()).error, /no longer queued/)
  assert.equal(f.count(), 0)
  assert.equal((await f.state()).tasks[0].stage, 'Done')
})

test('a delayed failed verification recovers the concurrent launch receipt without redispatch', async (t) => {
  const f = await fixture(t)
  await f.save([f.queue])
  const body = { ...f.launch, queueId: f.queue.id }
  const res = await duringVerification(f, () => f.accepted(body), 'failed-read')
  assert.equal(res.status, 200)
  assert.equal((await res.json()).id, body.requestId)
  await f.completed()
  assert.deepEqual(f.reads, [metadata, jobs, metadata, jobs])
  assert.equal(f.count(), 1)
  assert.equal((await f.state()).tasks.length, 1)
})

test('an unrelated session finishing during verification does not block a fresh CI launch', async (t) => {
  const f = await fixture(t)
  const sibling = {
    ...f.launch,
    requestId: crypto.randomUUID(),
    origin: { ...f.launch.origin, source: 148 },
    session: { title: 'Sibling task' },
    prompt: 'Sibling task',
  }
  const started = await f.post('start', sibling)
  assert.equal(started.status, 200, await started.text())
  const [running] = (await f.state()).tasks
  await f.save([running])
  const response = await duringVerification(
    f,
    async () => {
      const events = await f.post('events', { id: sibling.requestId })
      assert.match(await events.text(), /Factory.*ready/)
      await f.save([{ ...running, stage: 'Review', following: false, outcome: 'completed' }])
    },
    'immediate',
  )
  assert.equal(response.status, 200, await response.text())
  assert.equal(f.count(), 2)
  assert.equal((await f.state()).tasks.find((row) => row.id === 148)?.stage, 'Review')
})

test('a fresh CI launch cannot take a session number claimed during verification', async (t) => {
  const f = await fixture(t)
  const competing = { ...f.queue, dispatchId: crypto.randomUUID(), title: 'Another window' }
  const response = await duringVerification(f, () => f.save([competing]), 'immediate')
  assert.equal(response.status, 400)
  assert.equal(f.count(), 0)
  assert.deepEqual((await f.state()).tasks, [competing])
})

test('a mixed batch can acknowledge its faster sibling while CI verification is pending', async (t) => {
  const f = await fixture(t)
  const sibling = {
    ...f.queue,
    id: 148,
    dispatchId: crypto.randomUUID(),
    title: 'Sibling task',
    investigation: undefined,
    instructions: 'Sibling task',
    entries: [{ kind: 'user' as const, text: 'Sibling task' }],
  }
  await f.save([f.queue, sibling])
  const res = await duringVerification(f, async () => {
    const start = await f.post(
      'start',
      {
        ...f.launch,
        origin: { ...f.launch.origin, source: sibling.id },
        requestId: sibling.dispatchId,
        queueId: sibling.id,
        session: { title: sibling.title },
        prompt: sibling.instructions,
      },
      { 'X-Factory-Tasks': (await f.state()).version },
    )
    assert.equal(start.status, 200, await start.text())
    await f.save((await f.state()).tasks)
  })
  assert.equal(res.status, 200, await res.text())
  assert.equal(f.count(), 2)
  const { tasks } = await f.state()
  assert.equal(tasks.find((row) => row.id === sibling.id)?.job, sibling.dispatchId)
  assert.equal(tasks.find((row) => row.id === f.queue.id)?.job, f.launch.requestId)
})
