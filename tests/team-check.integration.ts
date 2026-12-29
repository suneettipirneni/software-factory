import assert from 'node:assert/strict'
import test from 'node:test'
import type { RepairOptions } from '../server/repairs.ts'
import { teamDeliveryCheck } from '../shared/teamDeliveries.ts'
import { teamDeliveries } from '../server/teamDeliveries.ts'
import { branchTopicId } from '../shared/branchTopic.ts'
import { discoverProjects } from '../server/scopes.ts'
import { deliveryIndex } from '../server/deliveryIndex.ts'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, basename } from 'node:path'
import { tmpdir } from 'node:os'

test('Team check cannot report a match after the delivery changes during approval revalidation', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-team-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cwd = join(dir, 'source')
  mkdirSync(cwd)
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.local',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      },
    )
  git(cwd, 'init', '-q', '-b', 'main')
  writeFileSync(join(cwd, 'file'), 'base\n')
  git(cwd, 'add', 'file')
  git(cwd, 'commit', '-qm', 'base')
  const head = git(cwd, 'rev-parse', 'HEAD').trim()
  const scopes = await discoverProjects(cwd, '', join(dir, 'trees'))
  const branch = 'repair'
  const { selected: target } = await scopes.handle('root', { action: 'create', branch, head })
  const repair = (await scopes.checkout(target)).path
  writeFileSync(join(repair, 'file'), 'approved\n')
  const patch = git(repair, 'diff', '--full-index')
  const { checkout, result } = await scopes.deliver(target, {
    branch: 'delivery',
    head,
    prepared: { patch, paths: ['file'] },
    check() {},
    async revalidate() {},
  })
  assert.equal(result.phase, 'staged')
  const project = 'local/source',
    repo = 'local/' + basename(repair)
  const topic = {
    head,
    branch: 'refs/heads/main',
    tip: 'a'.repeat(40),
    base: 'refs/heads/base',
    ancestor: 'b'.repeat(40),
    paths: [],
  }
  const revision = 'c'.repeat(64),
    id = randomUUID(),
    root = branchTopicId(project, topic)
  const receipt = {
    id,
    root,
    project,
    head,
    branch,
    target,
    phase: 'ready',
    digest: 'e'.repeat(64),
    updated: 1,
    title: 'Fix',
  }
  const storage = {
    repair: () => receipt,
    goalPosts: () => [{ id: root, repo: project, branch: topic, channel: 'team', author: 'You' }],
  }
  const step = {
    id: 12,
    role: 'Reviewer',
    cycle: 1,
    failed: 0,
    outcome: 'completed',
    job: randomUUID(),
  }
  const goal = {
    id: randomUUID(),
    repo,
    steps: [step],
    requestId: id,
    status: 'review',
    next: 'Reviewer',
    cycle: 1,
    budget: 1,
    write: true,
    checks: ['test'],
    title: 'Fix',
    instructions: 'Fix',
    repair: { branch, topic, target, replies: [], origin: { id, root, workspace: 'root' } },
  }
  const task = {
    id: 12,
    job: step.job,
    goal: goal.id,
    repo,
    source: 'Codex',
    agent: 'Codex',
    branch,
    stage: 'Done',
    outcome: 'completed',
    title: 'Review',
    seconds: 1,
    entries: [],
    decision: 'Approved',
    acceptance: [{ text: 'test', done: true }],
    evidence: 'OK',
    repairProof: { revision, selected: [], acknowledged: false },
  }
  const delivery = {
    attempt: randomUUID(),
    goal: goal.id,
    branch: 'delivery',
    head,
    source: target,
    target: checkout.id,
    updated: 2,
    revision,
    count: 1,
    phase: 'staged',
    expected: await deliveryIndex(checkout.path, head),
  }
  const journal = { goals: [goal], tasks: [task], deliveries: [delivery] }

  type Runtime = RepairOptions['runtime']
  // Use the live journal path without starting either runtime. All checkout
  // discovery, branch pinning, staging and index reads use real Git.
  const live = {
    cwd: repair,
    check() {},
    storage: { repairJournal: () => structuredClone(journal) },
  } as unknown as Runtime
  const options = {
    scope: 'root',
    runtime: { cwd, storage } as unknown as Runtime,
    check() {},
    active: (key: string) => (key === target ? live : undefined),
    scopes,
  }
  const query = {
    action: 'check' as const,
    project,
    id,
    root,
    revision,
    head,
    target,
    attempt: delivery.attempt,
    updated: 2,
  }
  const check = async (projects: typeof scopes) =>
    teamDeliveryCheck.parse(await teamDeliveries(query, { ...options, scopes: projects })).status
  assert.equal(await check(scopes), 'matches')
  // A matching destination cannot outlive the approval that authorized the read.
  await assert.rejects(
    check({
      ...scopes,
      async inspectDelivery(...args) {
        const result = await scopes.inspectDelivery(...args)
        assert.equal(result, 'matches')
        task.decision = 'Changes requested'
        return result
      },
    }),
    /approval changed/,
  )
  task.decision = 'Approved'

  let calls = 0
  const status = await check({
    ...scopes,
    async checkout(...args) {
      if (args[0] === target && ++calls === 2) {
        writeFileSync(join(checkout.path, 'file'), 'new staged bytes\n')
        git(checkout.path, 'add', 'file')
      }
      return scopes.checkout(...args)
    },
  })
  assert.ok(calls >= 2)
  assert.notEqual(await deliveryIndex(checkout.path, head), delivery.expected)
  assert.ok(
    status === 'changed' || status === 'unavailable',
    'Unexpected Team check result: ' + status,
  )
  assert.equal(await check(scopes), 'changed')
})
