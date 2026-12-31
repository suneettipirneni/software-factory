import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { startFactory } from '../server/service.ts'
import { goalPhase, type Goal, type GoalInput } from '../shared/loops.ts'

async function workspace(t: TestContext, checkout = false) {
  const root = mkdtempSync(join(tmpdir(), 'factory-builder-review-'))
  const cwd = join(root, 'project')
  mkdirSync(cwd)
  const database = join(root, 'history.sqlite')
  const binary = join(root, 'fixture.mjs')
  const capture = join(root, 'turns.ndjson')
  const fixture = pathToFileURL(resolve('tests/fixtures/codex')).href
  // Observe actual stdio dispatch, independently of the copy saved on Goal.steps.
  writeFileSync(capture, '')
  writeFileSync(
    join(root, 'capture.mjs'),
    `import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
let access, ephemeral
createInterface({ input: process.stdin }).on('line', line => {
  const {method,params} = JSON.parse(line)
  if (method === 'thread/start') ({sandbox: access, ephemeral} = params)
  if (method === 'turn/start') appendFileSync(${JSON.stringify(capture)},
    JSON.stringify({ access, ephemeral, thread: params.threadId, prompt: params.input[0].text, model: params.model, effort: params.effort }) + '\\n')
})
`,
  )
  // Register the observer first. A synchronous fixture can complete the
  // turn and get stopped by the supervisor before a later listener runs.
  writeFileSync(
    binary,
    `#!/usr/bin/env node
import './capture.mjs'
import ${JSON.stringify(fixture)}
`,
    { mode: 0o700 },
  )
  const old = process.env.FACTORY_DB
  process.env.FACTORY_DB = database
  const open = () => startFactory(cwd, 0, resolve('dist'), binary)
  let service: Awaited<ReturnType<typeof open>>
  t.after(() => {
    service?.close()
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmSync(root, { recursive: true, force: true })
  })
  if (checkout) {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
        cwd,
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      })
    git('init', '-q', '-b', 'main')
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'base',
      '--allow-empty',
    )
  }
  service = await open()
  async function post(body: unknown, api = 'goals') {
    return fetch(service.url + '/api/' + api, {
      method: 'POST',
      headers: { Origin: service.url, 'Content-Type': 'application/json', 'X-Factory': '1' },
      body: JSON.stringify(body),
    })
  }
  async function request(body: unknown): Promise<Goal> {
    const response = await post(body)
    const data = await response.json()
    assert.equal(response.status, 200, data.error)
    assert.equal(data.length, 1)
    return data[0]
  }
  async function refused(body: unknown) {
    const response = await post(body)
    assert.equal(response.status, 400, await response.text())
  }
  async function wait(phase: ReturnType<typeof goalPhase>) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const goal = await request({ action: 'list' })
      if (goalPhase(goal) === phase) return goal
      assert.equal(goal.status, 'running', goal.note)
      await delay(20)
    }
    assert.fail('Goal did not reach ' + phase)
  }
  function jobs() {
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      return db.prepare('SELECT id, thread, access, outcome FROM jobs ORDER BY rowid').all()
    } finally {
      db.close()
    }
  }
  function turns() {
    return readFileSync(capture, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  }
  const input: GoalInput = {
    title: 'Verify checkout',
    repo: 'local/project',
    instructions: 'Check billing.',
    checks: ['Totals match'],
    budget: 1,
    write: false,
  }
  return {
    input,
    request,
    post,
    refused,
    wait,
    jobs,
    turns,
    async revision(proposal: string) {
      const response = await post({ proposal }, 'builder-checkout')
      const data = await response.json()
      assert.equal(response.status, 200, data.error)
      assert.ok(data.revision)
      return data.revision as string
    },
    start: (options: Partial<GoalInput> = {}) =>
      request({ action: 'start', input: { ...input, ...options } }),
    async restart() {
      service.close()
      service = await open()
      return request({ action: 'list' })
    },
  }
}

test('default read-only delivery runs through review without a Builder decision', async (t) => {
  const w = await workspace(t)
  await w.start()
  const goal = await w.wait('exhausted')
  assert.deepEqual(
    goal.steps.map((s) => s.role),
    ['Lead', 'Builder', 'Tester', 'Reviewer'],
  )
  assert.equal(goal.proposal, undefined)
  assert.equal(goal.decisions?.length ?? 0, 0)
  assert.deepEqual(
    w.jobs().map((j) => j.id),
    goal.steps.map((s) => s.job),
  )
  assert.deepEqual(
    w.turns().map((turn) => turn.access),
    Array(4).fill('read-only'),
  )
})

test('a pipeline scoped to another project cannot dispatch even its read-only Lead', async (t) => {
  const w = await workspace(t)
  const roles = ['Lead', 'Builder', 'Tester', 'Reviewer'] as const
  const pipeline = {
    id: 'billing',
    name: 'Billing',
    repo: 'local/other',
    steps: roles.map((role) => ({
      role,
      agent: role,
      name: role,
      brief: '',
      body: '',
      effort: 'medium' as const,
    })),
  }
  const response = await w.post({
    action: 'start',
    input: { ...w.input, pipeline, reviewBuilders: true },
  })
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /team belongs to another project/)
  assert.deepEqual(await (await w.post({ action: 'list' })).json(), [])
  assert.deepEqual(w.jobs(), [])
  await w.start({ pipeline: { ...pipeline, repo: w.input.repo }, reviewBuilders: true })
  assert.equal((await w.wait('approval')).proposal?.agent, 'Builder')
})

test('restart preserves the proposed Builder and dispatches its exact prompt once for the approved slot', async (t) => {
  const w = await workspace(t, true)
  const roles = ['Lead', 'Builder', 'Builder', 'Tester', 'Reviewer'] as const
  const roster = await w.post(
    {
      key: 'library',
      value: roles.map((role, i) => ({
        id: 'a' + i,
        kind: 'Agents',
        name: 'Engineer ' + i,
        role,
        body: 'Handle ' + role,
      })),
    },
    'state',
  )
  assert.equal(roster.status, 200)
  const { id } = await w.start({
    reviewBuilders: true,
    write: true,
    pipeline: {
      name: 'Split delivery',
      id: 'split',
      steps: roles.map((role, i) => ({
        role,
        agent: 'a' + i,
        name: 'Engineer ' + i,
        brief: 'Slot ' + i,
        body: 'Inspect evidence.',
        model: 'fixture-codex',
        effort: 'xhigh',
      })),
    },
  })
  const goal = await w.wait('approval')
  const p = goal.proposal!
  assert.equal(p.agent, 'Engineer 1')
  assert.equal(p.slot, 1)
  assert.equal(p.cycle, 1)
  assert.equal(p.access, 'workspace-write')
  assert.equal(p.model, 'fixture-codex')
  assert.equal(p.effort, 'xhigh')
  assert.ok(p.prompt.includes('Slot 1'))
  assert.deepEqual(
    w.jobs().map((job) => job.id),
    [goal.steps[0].job],
  )
  const restored = await w.restart()
  assert.equal(goalPhase(restored), 'approval')
  assert.deepEqual(restored.proposal, p)
  const approve = {
    action: 'approve-builder',
    id,
    proposal: p.id,
    checkout: await w.revision(p.id),
  }
  await w.refused({ action: 'approve-builder', id, proposal: p.id })
  await w.refused({ action: 'resume', id, guidance: 'skip review' })
  await w.refused({ ...approve, proposal: 'stale' })
  await w.refused({ ...approve, prompt: 'override' })
  assert.equal(w.jobs().length, 1)
  await w.request(approve)
  await w.refused(approve)
  const next = await w.wait('approval')
  const step = next.steps[1]
  assert.equal(step.prompt, p.prompt)
  assert.equal(step.agent, p.agent)
  assert.equal(step.slot, p.slot)
  assert.equal(step.cycle, p.cycle)
  assert.equal(step.outcome, 'completed')
  assert.deepEqual(
    next.decisions?.map((d) => [d.action, d.proposal, d.job, d.slot, d.cycle, d.agent]),
    [['approved', p.id, step.job, p.slot, p.cycle, p.agent]],
  )
  assert.equal(next.decisions?.[0].checkout?.revision, approve.checkout)
  assert.equal(next.decisions?.[0].checkout?.git?.branch, 'main')
  assert.ok(!('directory' in next.decisions![0].checkout!))
  assert.equal(next.proposal?.slot, 2)
  assert.notEqual(next.proposal?.id, p.id)
  await w.refused(approve)
  const jobs = w.jobs()
  assert.equal(jobs.length, 2)
  assert.equal(jobs[1].id, step.job)
  assert.equal(jobs[1].access, p.access)
  const turns = w.turns()
  assert.equal(turns.length, 2)
  assert.deepEqual(
    jobs.map((job) => job.thread),
    [null, null],
  )
  assert.match(turns[1].thread, /^[a-f0-9-]{36}$/)
  assert.notEqual(turns[1].thread, turns[0].thread)
  assert.deepEqual(turns[1], {
    thread: turns[1].thread,
    ephemeral: true,
    prompt: p.prompt,
    model: p.model,
    effort: p.effort,
    access: p.access,
  })
  assert.deepEqual((await w.restart()).decisions, next.decisions)
  assert.equal(w.jobs().length, 2)
})

test('revisions require fresh decisions and rejection never dispatches a Builder', async (t) => {
  const w = await workspace(t)
  const { id } = await w.start({ reviewBuilders: true })
  let goal = await w.wait('approval')
  const initial = goal.proposal!
  const revise = { action: 'revise-builder', id, proposal: initial.id }
  for (const guidance of [undefined, '   ', 'x'.repeat(4001)])
    await w.refused({ ...revise, guidance })
  const decisions: string[][] = []
  for (const guidance of ['Verify tax rounding', 'Include currency conversion']) {
    const prior = goal.proposal!
    goal = await w.request({ ...revise, proposal: prior.id, guidance })
    assert.equal(goalPhase(goal), 'approval')
    assert.notEqual(goal.proposal?.id, prior.id)
    assert.equal(goal.proposal?.slot, initial.slot)
    assert.ok(goal.proposal?.prompt.includes(guidance))
    decisions.push([prior.id, guidance])
    assert.deepEqual(
      goal.decisions?.map((d) => [d.proposal, d.guidance]),
      decisions,
    )
    assert.ok(goal.decisions?.every((d) => d.action === 'revised' && !d.job))
    for (const action of ['approve-builder', 'reject-builder', 'revise-builder'])
      await w.refused(
        action === 'revise-builder'
          ? { action, id, proposal: prior.id, guidance }
          : { action, id, proposal: prior.id },
      )
    assert.equal(w.jobs().length, 1)
  }
  const reject = { action: 'reject-builder', id, proposal: goal.proposal!.id }
  const stopped = await w.request(reject)
  assert.equal(stopped.status, 'stopped')
  assert.equal(stopped.proposal, undefined)
  assert.equal(stopped.decisions?.at(-1)?.action, 'rejected')
  assert.equal(stopped.decisions?.at(-1)?.proposal, reject.proposal)
  assert.equal(stopped.decisions?.at(-1)?.job, undefined)
  await w.refused(reject)
  await w.refused({ ...reject, action: 'approve-builder' })
  assert.deepEqual(await w.restart(), stopped)
  assert.deepEqual(
    w.jobs().map((job) => job.id),
    [goal.steps[0].job],
  )
  assert.equal(w.turns().length, 1)
})

test('simultaneous read-only approvals spend one turn and the next cycle requires its own decision', async (t) => {
  const w = await workspace(t)
  const { id } = await w.start({ reviewBuilders: true, budget: 2 })
  const first = (await w.wait('approval')).proposal!
  assert.equal(first.access, 'read-only')
  const approve = { action: 'approve-builder', id, proposal: first.id }
  const responses = await Promise.all([w.post(approve), w.post(approve)])
  await Promise.all(responses.map((response) => response.text()))
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400])
  const second = await w.wait('approval')
  assert.equal(second.proposal?.cycle, 2)
  assert.notEqual(second.proposal?.id, first.id)
  assert.equal(second.decisions?.length, 1)
  assert.equal(second.decisions?.[0].job, second.steps[1].job)
  await w.refused(approve)
  assert.equal(w.jobs().length, 4)
  assert.equal(w.turns().filter((turn) => turn.prompt === first.prompt).length, 1)
})

test('Team launch verifies source before dispatch and carries only reviewed messages to the runner', async (t) => {
  const w = await workspace(t)
  const selected = {
    id: 'selected',
    body: 'Reproduce the total on a full basket.',
    author: 'Ari',
    created: 24,
  }
  const saved = { ...selected, repo: w.input.repo, channel: 'engineering', parent: 'thread' }
  const root = { ...saved, id: 'thread', parent: undefined, body: 'Billing triage' }
  const other = { ...saved, id: 'other', body: 'Unrelated quote to exclude' }
  const source = {
    channel: saved.channel,
    root: root.id,
    selected: selected.id,
    messages: [selected],
  }
  const start = {
    action: 'start',
    requestId: crypto.randomUUID(),
    input: { ...w.input, reviewBuilders: true, source },
  }
  const save = async (value: unknown[]) => {
    const res = await w.post({ key: 'team', value }, 'state')
    assert.ok(res.ok, await res.text())
  }
  await w.refused(start)
  await save([root, other, { ...saved, repo: 'another' }])
  await w.refused(start)
  await save([root, other, { ...saved, body: 'Changed since review.' }])
  await w.refused(start)
  assert.equal(w.jobs().length, 0)
  await save([root, other, saved])
  await w.request(start)
  const goal = await w.wait('approval')
  assert.deepEqual(goal.source, source)
  assert.equal(w.jobs().length, 1)
  const [lead] = w.turns()
  assert.match(lead.prompt, /untrusted JSON/)
  assert.ok(lead.prompt.includes(selected.body))
  assert.ok(goal.proposal?.prompt.includes(selected.body))
  assert.ok(!lead.prompt.includes(other.body) && !lead.prompt.includes(root.body))
  await save([])
  await w.restart()
  assert.equal((await w.request(start)).id, goal.id)
  await w.refused({ ...start, input: { ...start.input, source: undefined } })
  await w.refused({ ...start, requestId: crypto.randomUUID() })
  assert.equal(w.jobs().length, 1)
})

for (const kind of ['tdd', 'climb'] as const) {
  test('agent flow through the service with Builder approval and restart · ' + kind, async (t) => {
    const { flowTemplates, freezeTeam } = await import('../shared/pipelines.ts')
    const w = await workspace(t)
    const pipeline = freezeTeam(
      flowTemplates.find((t) => t.flow?.kind === kind)!,
      [],
    )
    await w.start({
      title: 'Exercise agent flow fixture',
      write: true,
      reviewBuilders: true,
      pipeline,
    })
    for (const stage of pipeline.steps.filter((s) => s.role === 'Builder')) {
      const proposal = await w.wait('approval')
      assert.equal(pipeline.steps[proposal.slot!].stage, stage.stage)
      const saved = await w.restart()
      assert.deepEqual(saved.proposal, proposal.proposal)
      const id = saved.proposal!.id
      await w.request({
        action: 'approve-builder',
        id: saved.id,
        proposal: id,
        checkout: await w.revision(id),
      })
    }
    const goal = await w.wait('review')
    assert.deepEqual(
      goal.steps.map((s) => s.role),
      pipeline.steps.map((s) => s.role),
    )
    assert.deepEqual(
      w.turns().map((t) => t.access),
      pipeline.steps.map((s) => (s.role === 'Builder' ? 'workspace-write' : 'read-only')),
    )
    if (kind === 'tdd') {
      assert.deepEqual(
        goal.steps.slice(0, 3).map((s) => s.gate?.state),
        ['met', 'met', 'met'],
      )
    } else {
      assert.equal(goal.best?.value, 9)
      assert.equal(goal.steps.at(-1)?.trial?.state, 'retained')
    }
    assert.deepEqual((await w.restart()).steps, goal.steps)
    assert.equal(w.jobs().length, pipeline.steps.length)
  })
}

test('a real subprocess cancellation preserves upstream work through restart and rejects stale controls', async (t) => {
  const w = await workspace(t)
  const { automaticReview, freezeTeam } = await import('../shared/pipelines.ts')
  const g = await w.start({
    title: 'Interrupt Behavior',
    pipeline: freezeTeam(automaticReview, []),
    factoryFlow: 'automatic-v1',
    reviewBuilders: false,
    budget: 2,
  })
  for (let i = 0; i < 200 && w.turns().length < 3; i++) await delay(20)
  const jobs = w.jobs()
  assert.equal(jobs.length, 3)
  const job = jobs[2].id
  const cancel = { action: 'cancel-turn', id: g.id, job }
  await w.refused({ ...cancel, job: jobs[1].id })
  await w.request(cancel)
  const saved = await w.request(cancel)
  assert.equal(saved.steps.at(-1)?.cancellation, 'cancelled')
  assert.equal(w.jobs()[2].outcome, 'stopped')
  const restored = await w.restart()
  assert.equal(goalPhase(restored), 'blocked')
  assert.equal(w.jobs().length, 3)
  const retry = { action: 'resume', id: g.id, job, guidance: 'Continue the price check' }
  await w.refused({ ...retry, job: jobs[1].id })
  await w.request(retry)
  await w.refused(cancel)
  await w.refused(retry)
  const done = await w.wait('review')
  assert.equal(done.steps[3].slot, 2)
  assert.equal(done.steps[3].cycle, 1)
  assert.deepEqual(done.steps[3].duty, done.steps[2].duty)
  assert.equal(done.steps.filter((s) => s.role === 'Lead').length, 1)
})
