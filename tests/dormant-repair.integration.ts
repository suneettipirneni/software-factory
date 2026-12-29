import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { checkoutOverride } from '../server/db/checkoutOverride.ts'
import { inspectRepair } from '../server/repairProgress.ts'
import { workspaceRuntime } from '../server/runtime.ts'
import { discoverProjects } from '../server/scopes.ts'
import { openStore } from '../server/storage.ts'
import { goalPhase, type Goal, type Step } from '../shared/loops.ts'
import { repairProgress } from '../shared/repairProgress.ts'
import { branchPost } from '../src/team/branchDiscussion.ts'

async function fixture(t: TestContext) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-dormant-')))
  const source = join(temp, 'source')
  const child = join(temp, 'child')
  const original = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(temp, 'journal.sqlite')
  let live: ReturnType<typeof workspaceRuntime> | undefined
  t.after(() => {
    live?.close()
    if (original === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = original
    rmSync(temp, { recursive: true, force: true })
  })
  mkdirSync(source)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgSign=false',
        ...args,
      ],
      {
        cwd: source,
        encoding: 'utf8',
        stdio: 'pipe',
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      },
    ).trim()
  git('init', '-b', 'main')
  git('commit', '--allow-empty', '-m', 'Base')
  const tip = git('rev-parse', 'HEAD')
  git('switch', '-c', 'topic')
  git('commit', '--allow-empty', '-m', 'Topic')
  const head = git('rev-parse', 'HEAD')
  const branch = 'repair/fix'
  git('worktree', 'add', '-b', branch, child, head)
  const scopes = await discoverProjects(source, '', join(temp, 'trees'))
  const target = (await scopes.handle('root', { action: 'list' })).choices.find(
    (row) => row.path === child,
  )!.id
  const checkout = await scopes.checkout(target)
  const file = checkoutOverride(target, child, checkout.key)!
  assert.ok(file.startsWith(process.env.FACTORY_DB + '.'))
  const topic = {
    branch: 'refs/heads/topic',
    head,
    base: 'refs/heads/main',
    tip,
    ancestor: tip,
    paths: [],
  }
  const project = 'local/source'
  const post = branchPost([], { project, channel: 'review', note: 'Review this', topic })
  const id = randomUUID(),
    root = post.id
  const storage = openStore(source, ':memory:')
  t.after(() => storage.close())
  storage.save({ key: 'team', value: [post] })
  storage.reserveRepair({ id, root, project, branch, head, title: 'Fix', digest: 'a'.repeat(64) })
  storage.advanceRepair(id, 'creating', { phase: 'created', target })
  const receipt = storage.advanceRepair(id, 'created', { phase: 'ready' })
  const goal: Goal = {
    id: randomUUID(),
    requestId: id,
    repo: 'local/child',
    title: 'Fix',
    instructions: 'Private instructions',
    checks: ['Private check'],
    repair: { target, branch, topic, replies: [], origin: { workspace: 'root', root, id } },
    budget: 2,
    write: true,
    reviewBuilders: true,
    status: 'running',
    cycle: 1,
    slot: 1,
    next: 'Builder',
    started: 1,
    feedback: [],
    note: 'Private note',
    steps: [],
  }
  const pending: Step = {
    id: 42,
    job: randomUUID(),
    role: 'Builder',
    cycle: 1,
    slot: 1,
    started: 2,
    prompt: 'Private prompt',
    files: [],
    commands: [],
    failed: 0,
  }
  const read = async () =>
    repairProgress.parse(await inspectRepair(receipt, 'root', storage, scopes, () => live))
  function activate() {
    live = workspaceRuntime(
      target,
      checkout,
      resolve('tests/fixtures/codex'),
      resolve('dist'),
      () => [],
    )
    return live
  }
  function save(checkpoint: Goal) {
    const db = openStore(child, file, undefined, checkout.key)
    try {
      db.saveGoal(checkpoint)
    } finally {
      db.close()
    }
  }
  function snapshot() {
    const db = new DatabaseSync(pathToFileURL(file).href + '?mode=ro&immutable=1', {
      readOnly: true,
    })
    try {
      assert.equal(db.prepare('SELECT count(*) AS n FROM jobs').get()?.n, 0)
    } finally {
      db.close()
    }
    const files = readdirSync(temp).sort()
    assert.ok(!files.some((name) => /-(wal|shm|journal)$/.test(name)))
    return { files, bytes: readFileSync(file), ctime: statSync(file, { bigint: true }).ctimeNs }
  }
  return { goal, pending, read, activate, save, snapshot, git, child, branch }
}

test('dormant reservations cannot report live work or trigger recovery on first or repeated reads', async (t) => {
  const { goal, pending, read, save, snapshot, activate } = await fixture(t)
  for (const [phase, status, steps] of [
    ['ready', 'running', []],
    ['pausing', 'paused', [pending]],
    ['recovering', 'blocked', [pending]],
    ['working', 'running', [pending]],
  ] as const) {
    const checkpoint = { ...goal, status, steps: [...steps] }
    assert.equal(goalPhase(checkpoint), phase)
    save(checkpoint)
    const before = snapshot()
    for (let n = 0; n < 2; n++) {
      const result = await read()
      assert.equal(result.phase, 'interrupted', phase)
      assert.doesNotMatch(JSON.stringify(result), /Private/)
      assert.deepEqual(snapshot(), before)
    }
  }
  // Only a deliberate activation can retire the reservation lacking a job.
  const live = activate()
  assert.equal((await read()).phase, 'blocked')
  assert.equal(live.storage.goals()[0].steps.length, 0)
  assert.equal(live.runner.activeCount(), 0)
})

test('dormant Builder approval survives reads and activation, with no progress on a different branch', async (t) => {
  const { goal, read, save, snapshot, activate, git, child, branch } = await fixture(t)
  const checkpoint: Goal = {
    ...goal,
    status: 'paused',
    proposal: {
      id: randomUUID(),
      created: 2,
      prompt: 'Private proposal',
      cycle: 1,
      slot: 1,
      agent: 'Builder',
      access: 'workspace-write',
      effort: 'medium',
    },
  }
  assert.equal(goalPhase(checkpoint), 'approval')
  save(checkpoint)
  const before = snapshot()
  const progress = await read()
  assert.equal(progress.phase, 'approval')
  assert.equal(progress.role, 'Builder')
  assert.doesNotMatch(JSON.stringify(progress), /Private/)
  git('-C', child, 'switch', '-c', 'same-head')
  assert.deepEqual(await read(), { phase: 'unavailable' })
  git('-C', child, 'switch', branch)
  assert.deepEqual(await read(), progress)
  assert.deepEqual(snapshot(), before)
  const live = activate()
  assert.deepEqual(await read(), progress)
  assert.deepEqual(live.storage.goals()[0], checkpoint)
  assert.equal(live.runner.activeCount(), 0)
})
