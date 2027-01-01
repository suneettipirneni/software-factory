import { chatComparison, confirmedGoal } from '../src/team/goalRequest.ts'
import { legacyLibrary } from '../src/workspace/agentProfiles.ts'
import { staffProject } from '../shared/production/staffing.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { startFactory } from '../server/service.ts'
import type { ProductionAction, ProductionState } from '../shared/production/contracts.ts'
import { landingPlatforms } from '../shared/production/lander.ts'

const skills = {
  'design-principles': 'Prefer simple answers.',
  'project-goals': 'Return 42 every time.',
  'empirical-research': 'Measure with node tests.',
}
const models = ['one', 'two', 'three', 'four']
const intake = {
  type: 'intake',
  title: 'Fix arithmetic',
  claim: 'Return 42 instead of zero.',
  source: 'Team #1',
  goal: skills['project-goals'],
  principle: skills['design-principles'],
  models,
  verify: 'node --test',
} as const
async function setup(t: TestContext, timed = false) {
  const home = mkdtempSync(join(tmpdir(), 'production-'))
  const cwd = join(home, 'project')
  mkdirSync(cwd)
  const old = process.env.HOME,
    db = process.env.FACTORY_DB
  process.env.HOME = home
  process.env.FACTORY_DB = join(home, 'journal.sqlite')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      encoding: 'utf8',
    }).trim()
  git('init', '-q', '-b', 'main')
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 0')
  writeFileSync(
    join(cwd, 'answer.test.cjs'),
    "require('node:test')('answer',()=>require('node:assert/strict').equal(require('./answer.cjs'),42))",
  )
  if (timed)
    copyFileSync(resolve('tests/fixtures/production-timing.cjs'), join(cwd, 'timing.test.cjs'))
  git('add', '.')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'baseline')
  const open = () =>
    startFactory(cwd, 0, resolve('dist'), resolve('tests/fixtures/production-codex.cjs'))
  let app = await open()
  t.after(() => {
    app.close()
    if (old === undefined) delete process.env.HOME
    else process.env.HOME = old
    if (db === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = db
    rmSync(home, { recursive: true, force: true })
  })
  let revision = 0
  async function post(action: ProductionAction, expected = revision, project = 'local/project') {
    const response = await fetch(app.url + '/api/production', {
      method: 'POST',
      headers: { Origin: app.url, 'X-Factory': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, revision: expected, project }),
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error)
    if (result.revision !== undefined) revision = result.revision
    return result as ProductionState
  }
  async function wait() {
    for (let i = 0; i < 600 && app.busy(); i++) await delay(50)
    assert.equal(app.busy(), false)
    return post({ type: 'read' })
  }
  async function restart() {
    app.close()
    app = await open()
    return post({ type: 'read' })
  }
  await post({ type: 'skills', skills })
  return { post, wait, restart, home, cwd, git, url: app.url }
}

test('Production route persists evidence, tests a real pinned patch, requires manual landing, and evaluates a skill edit', async (t) => {
  const { post, wait, restart, home, cwd, git } = await setup(t, true)
  const budget = { name: 'cold-start', maxMs: 2000 }
  const initial = await post({ ...intake, budget })
  const { id, base } = initial.tickets[0]
  await assert.rejects(post({ type: 'read' }, 0, 'other'), /matching checkout/)
  await assert.rejects(post({ type: 'build', id }), /prototype/)
  await assert.rejects(post({ type: 'research', id }, 0), /changed/)
  await assert.rejects(post({ ...intake, verify: 'echo ok' }), /standalone/)
  await assert.rejects(post(intake), /different acceptance target/)
  const grouped = await post({ ...intake, budget, source: 'Issue #2' })
  assert.equal(grouped.tickets.length, 1)
  assert.deepEqual(grouped.tickets[0].sources, ['Team #1', 'Issue #2'])
  await post({ type: 'research', id })
  const researched = (await wait()).tickets[0]
  assert.equal(researched.phase, 'decision', researched.error)
  assert.equal(researched.observation?.command, 'cat answer.cjs')
  assert.ok(researched.observation.baselineMs! > 0)
  assert.equal(researched.observation.baselineTest?.exitCode, 1)
  assert.match(researched.observation.baselineTest.output, /FACTORY_MS cold-start/)
  assert.equal(researched.research?.evidence.length, 6)
  await post({ type: 'build', id })
  const built = (await wait()).tickets[0]
  assert.equal(built.phase, 'queued', built.error)
  assert.equal(built.result?.winner, 1)
  for (const result of [built.research!, built.result]) {
    assert.equal(result.evidence.length, 6)
    for (const row of result.evidence)
      assert.ok(row.elapsedMs! > 0 && row.elapsedMs! <= budget.maxMs)
  }
  assert.equal((await restart()).landing.queue[0].patch, built.result?.patch)
  const prepared = await post({ type: 'prepare' })
  assert.equal(prepared.landing.active?.verify, intake.verify)
  assert.deepEqual(prepared.landing.active.budgets, [budget])
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'module.exports = 0')
  const script = join(home, 'check.mjs')
  writeFileSync(script, ((await post({ type: 'export' })) as unknown as { script: string }).script)
  const receipt = JSON.parse(
    execFileSync(process.execPath, [script, '--', 'node', '--test'], { encoding: 'utf8' }),
  )
  assert.equal(receipt.platform, process.platform)
  assert.equal(receipt.commit, prepared.landing.active?.commit)
  await assert.rejects(
    post({ type: 'receipt', receipt: { ...receipt, output: '# pass 2' }, trusted: true }),
    /timing/,
  )
  await assert.rejects(
    post({
      type: 'receipt',
      receipt: { ...receipt, command: '["--","node","--test","unrelated.test.cjs"]' },
      trusted: true,
    }),
  )
  const recorded = await post({ type: 'receipt', receipt, trusted: true })
  assert.equal(recorded.landing.phase, 'checking')
  await assert.rejects(post({ type: 'confirm', commit: receipt.commit }))
  // Only this host really executed. Exercise the other routing decisions using simulated receipts.
  for (const platform of landingPlatforms)
    if (platform !== receipt.platform)
      await post({ type: 'receipt', receipt: { ...receipt, platform }, trusted: true })
  assert.equal((await restart()).landing.phase, 'ready')
  await assert.rejects(post({ type: 'confirm', commit: receipt.commit }), /checkout changed/)
  git('merge', '--ff-only', receipt.commit)
  assert.equal((await post({ type: 'confirm', commit: receipt.commit })).tickets[0].phase, 'landed')
  // Use a fresh baseline on which both instruction variants have work to do.
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = -1')
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@localhost',
    'commit',
    '-qam',
    'second case',
  )
  await post({
    type: 'trial',
    skill: 'design-principles',
    proposed: 'Use numeric literals.',
    reason: 'Arithmetic noise',
    tasks: [{ task: 'Return the correct answer.', verify: 'node --test' }],
    models,
  })
  const trial = (await wait()).trials[0]
  assert.equal(trial.phase, 'won', trial.error)
  assert.equal(trial.results[0].winner, 1)
  await post({ type: 'adopt', id: trial.id })
  assert.equal((await restart()).skills['design-principles'], 'Use numeric literals.')
  await assert.rejects(post({ type: 'adopt', id: trial.id }))
  const report = (await post({ type: 'review' })).review!
  assert.equal(report.landed, 1)
  assert.equal(report.adopted, 1)
  assert.deepEqual((await restart()).review, report)
})

test('Weak claims stop, questions persist, cancelled and interrupted work never auto-restarts', async (t) => {
  const { post, wait, restart } = await setup(t)
  const ticket = async (claim: string) => {
    const { id } = (await post({ ...intake, claim })).tickets[0]
    await post({ type: 'research', id })
    return id
  }
  await ticket('Weak fixture')
  assert.equal((await wait()).tickets[0].phase, 'rejected')
  const id = await ticket('Ask fixture')
  assert.match((await wait()).tickets[0].error!, /rounded/)
  await assert.rejects(post({ type: 'retry', id }), /missing decision/)
  await post({
    type: 'skills',
    skills: {
      ...skills,
      'design-principles': skills['design-principles'] + '\nUse whole numbers.',
    },
  })
  await post({ type: 'retry', id })
  assert.equal((await wait()).tickets[0].research?.verdict, 'winner')
  const hang = await ticket('Hang fixture')
  await delay(350)
  await post({ type: 'read' })
  await post({ type: 'cancel', id: hang })
  await assert.rejects(post({ type: 'cancel', id: hang }))
  assert.equal((await restart()).tickets[0].phase, 'cancelled')
  await post({ type: 'retry', id: hang })
  await delay(350)
  const recovered = await restart()
  assert.equal(recovered.tickets[0].phase, 'failed')
  assert.match(recovered.tickets[0].error!, /interrupted/)
  assert.equal(recovered.landing.queue.length, 0)
})

test('Automatic handoff spends a build only after unanimous verification. An audit needs additional evidence', async (t) => {
  const { post, wait, restart } = await setup(t)
  const ticket = (await post(intake)).tickets[0]
  await post({ type: 'research', id: ticket.id, continueBuild: true })
  const ready = await wait()
  assert.equal(ready.tickets[0].phase, 'queued', ready.tickets[0].error)
  assert.equal(ready.tickets[0].research?.unanimous, true)
  assert.equal(ready.tickets[0].result?.evidence.length, 6)
  const audit = (await post({ ...intake, claim: 'Audit the regression guards.', audit: true }))
    .tickets[0]
  await post({ type: 'research', id: audit.id, continueBuild: true })
  await wait()
  const state = await restart()
  assert.equal(state.tickets[0].phase, 'failed')
  assert.match(state.tickets[0].error!, /five different/)
  // Both builders start together. The sibling may finish before it is stopped.
  const partial = state.tickets[0].attempts?.[0].result?.evidence ?? []
  assert.ok(partial.length >= 1 && partial.length <= 2)
  assert.ok(partial.every((c) => c.role === 'builder' && c.round === 1))
  assert.equal(new Set(partial.map((c) => c.candidate)).size, partial.length)
  assert.equal(state.landing.queue.length, 1)
})

test('two confirmed Team goals and an engineering question coexist with one writer', async (t) => {
  const { post, restart, url, git } = await setup(t)
  const repo = 'local/project'
  const api = async (path: string, body: unknown) => {
    const response = await fetch(url + '/api/' + path, {
      method: 'POST',
      headers: { Origin: url, 'X-Factory': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    if (!response.ok) throw Error(text)
    return text
  }
  const library = legacyLibrary()
  await api('state', { key: 'library', value: library })
  const proposal = (root: string, channel: string, body: string) => {
    const action = 'fix the default answer and test it'
    const request = {
      repo,
      channel,
      id: root,
      author: 'You',
      created: 1,
      body,
    }
    const answer = {
      ...request,
      parent: root,
      id: 'discussion-' + root + '-offer',
      author: 'Builder',
      created: 2,
      body: 'Want me to ' + action + '?',
      task: 1,
    }
    const yes = {
      ...request,
      parent: root,
      id: root + '-yes',
      created: 3,
      body: 'Yes, go ahead.',
      quoted: { id: answer.id, created: 2, body: answer.body, author: answer.author },
    }
    const brief = confirmedGoal({ request, answer, action, root, history: [] }, yes)
    const goal = chatComparison(
      brief,
      { goal: intake.goal, principle: intake.principle, verify: intake.verify },
      models,
    )
    return {
      posts: [request, answer, yes],
      action: { ...goal, crew: staffProject(library, action, []) },
    }
  }
  const first = proposal('one', 'general', 'Hang fixture. Fix the default value.')
  const second = proposal('two', '@build', 'Fix the answer in a second comparison.')
  await api('state', { key: 'team', value: [...first.posts, ...second.posts] })
  const writer = { access: 'workspace-write', prompt: 'Hold fixture writer', effort: 'medium' }
  const held = JSON.parse(await api('start', writer))
  const admitted = await post(first.action)
  const a = admitted.tickets[0]
  // The DM tab still has the first admission while the Lead checkpoints.
  let latest = admitted
  for (let i = 0; i < 100 && latest.revision === admitted.revision; i++) {
    await delay(50)
    latest = await post({ type: 'read' })
  }
  assert.ok(latest.revision > admitted.revision)
  await assert.rejects(post(first.action), /already been used/)
  const both = await post(second.action, admitted.revision)
  await assert.rejects(post(second.action, admitted.revision), /changed/)
  const b = both.tickets[0]
  assert.deepEqual(
    both.tickets.map((t) => t.phase),
    ['researching', 'researching'],
  )
  const question = {
    access: 'read-only',
    effort: 'medium',
    requestId: crypto.randomUUID(),
    origin: { repo, reporter: 'Builder', source: 149 },
    prompt: 'Want me to help? Latest message from the operator: What changed?',
    session: {
      title: 'Question',
      handoff: {
        discussion: 'topic',
        attempt: 'ask',
        from: 'You',
        channel: 'engineering',
        topic: 'What changed?',
        turn: 1,
        limit: 1,
      },
    },
  }
  const reply = JSON.parse(await api('start', question))
  assert.equal(JSON.parse(await api('start', question)).id, reply.id)
  assert.match(await api('events', reply), /turn.completed/)
  await assert.rejects(api('start', writer), /Workspace is busy/)
  await assert.rejects(api('start', { ...writer, access: 'read-only' }), /Workspace is busy/)
  await assert.rejects(
    api('start', {
      ...question,
      requestId: crypto.randomUUID(),
      browser: { id: crypto.randomUUID(), controlId: crypto.randomUUID() },
    }),
    /Workspace is busy/,
  )
  await assert.rejects(
    api('start', {
      ...question,
      requestId: crypto.randomUUID(),
      origin: { ...question.origin, repo: 'local/other' },
    }),
    /matching checkout/,
  )
  const untilQueued = async (count: number) => {
    for (let i = 0; i < 300; i++) {
      const state = await post({ type: 'read' })
      assert.ok(!state.tickets.some((t) => t.approval))
      for (const ticket of state.tickets) assert.notEqual(ticket.phase, 'failed', ticket.error)
      if (state.landing.queue.length === count) return state
      await delay(100)
    }
    throw Error('Timed out waiting for reviewed changes')
  }
  const partial = await untilQueued(1)
  assert.equal(partial.landing.queue[0].id, b.id)
  await assert.rejects(post({ type: 'prepare' }), /current comparison/)
  await post({ type: 'steer', id: a.id, changes: 'Add tests for Resume fixture.' })
  const done = await untilQueued(2)
  assert.deepEqual(
    done.landing.queue.map((c) => c.id),
    [b.id, a.id],
  )
  assert.deepEqual(done.tickets[0], partial.tickets[0])
  assert.ok(done.tickets.every((t) => t.productReview?.verdict === 'passed' && t.worklog?.length))
  await assert.rejects(post({ type: 'confirm', commit: a.base }), /workspace edits/)
  await api('stop', held)
  const reopened = await restart()
  assert.deepEqual(reopened.tickets, done.tickets)
  assert.deepEqual(reopened.landing, done.landing)
  assert.deepEqual(reopened.history, done.history)
  assert.equal(git('rev-parse', 'HEAD'), a.base)
})
