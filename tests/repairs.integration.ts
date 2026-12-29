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
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { startFactory } from '../server/service.ts'
import { repairReceipt } from '../shared/repairReceipt.ts'
import { goalDraft, type GoalDraft } from '../shared/goalDrafts.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'
import type { ScopeList } from '../shared/scopes.ts'
import type { TeamPost } from '../shared/contracts.ts'
import { branchPost } from '../src/team/branchDiscussion.ts'

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    {
      cwd,
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      stdio: 'pipe',
      encoding: 'utf8',
    },
  ).trimEnd()
}

async function fixture(t: TestContext) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-repair-api-')))
  const source = join(temp, 'source')
  const base = join(temp, 'isolated-worktrees')
  const file = join(temp, 'journal.sqlite')
  const original = {
    FACTORY_DB: process.env.FACTORY_DB,
    FACTORY_PROJECTS: process.env.FACTORY_PROJECTS,
  }
  let server: Awaited<ReturnType<typeof startFactory>>
  let pin = ''
  t.after(() => {
    server?.close()
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(temp, { recursive: true, force: true })
  })
  process.env.FACTORY_DB = file
  process.env.FACTORY_PROJECTS = ''
  mkdirSync(source)
  const run = (...args: string[]) => git(source, ...args)
  const write = (path: string, value: string) => writeFileSync(join(source, path), value)
  run('init', '-b', 'main')
  write('tracked.txt', 'baseline\n')
  run('add', 'tracked.txt')
  run('commit', '-m', 'Base')
  const tip = run('rev-parse', 'HEAD')
  run('switch', '-c', 'topic')
  write('tracked.txt', 'reviewed commit\n')
  run('commit', '-am', 'Review this')
  const head = run('rev-parse', 'HEAD')
  write('tracked.txt', 'private staged\n')
  run('add', 'tracked.txt')
  write('tracked.txt', 'private unstaged\n')
  write('local.tmp', 'private untracked')
  const topic = {
    branch: 'refs/heads/topic',
    head,
    base: 'refs/heads/main',
    tip,
    ancestor: tip,
    paths: ['tracked.txt'],
  }
  const root = branchPost([], {
    project: 'local/source',
    topic,
    note: 'Original post stays here',
    channel: 'review',
  })
  const reply = {
    id: randomUUID(),
    author: 'Ada',
    created: root.created + 1,
    body: 'Check the regression path',
  }
  const row = { ...reply, repo: root.repo, channel: root.channel, parent: root.id }
  const other = { ...row, id: randomUUID(), body: 'Unselected private reply' }
  const request = {
    action: 'prepare',
    id: randomUUID(),
    root: root.id,
    topic,
    branch: 'repair/login',
    title: 'Repair login',
    instructions: 'Fix the regression',
    checks: ['Verify rollback'],
    replies: [reply],
  }

  async function post(
    api: string,
    body: unknown,
    scope = 'root',
    extra: Record<string, string> = {},
  ) {
    return fetch(server.url + '/api/' + api, {
      method: 'POST',
      headers: {
        Origin: server.url,
        'Sec-Fetch-Site': 'same-origin',
        'X-Factory': '1',
        'Content-Type': 'application/json',
        'X-Factory-Workspace': scope,
        ...(pin ? { 'X-Factory-Root': pin } : {}),
        ...extra,
      },
      body: JSON.stringify(body),
    })
  }
  async function ok(api: string, body: unknown, scope = 'root', extra?: Record<string, string>) {
    const res = await post(api, body, scope, extra)
    const data = await res.json()
    assert.equal(res.status, 200, JSON.stringify(data))
    return data
  }
  async function restart() {
    server?.close()
    pin = ''
    server = await startFactory(
      source,
      0,
      resolve('dist'),
      resolve('tests/fixtures/codex'),
      0,
      base,
    )
    const info = await ok('info', {})
    assert.equal(info.project, root.repo)
    pin = info.rootPin
  }
  await restart()
  async function save(posts: TeamPost[]) {
    const state = await post('state', {})
    const tags = JSON.parse(state.headers.get('X-Factory-Revisions')!)
    await state.json()
    await ok('state', { key: 'team', value: posts }, 'root', {
      'X-Factory-Revision': tags.team ?? 'missing',
    })
  }
  await save([root, row, other])
  const list = async (scope = 'root') =>
    repairReceipt.array().parse(await ok('repairs', { action: 'list', root: root.id }, scope))
  const open = { action: 'open', root: root.id, id: request.id }
  async function reject(body: unknown, scope = 'root', api = 'repairs') {
    const response = await post(api, body, scope)
    const data = await response.json()
    assert.equal(response.status, 400, JSON.stringify(data))
    assert.equal(typeof data.error, 'string')
    assert.notEqual(data.error, 'Unknown action')
    return data.error as string
  }
  const projects = async (): Promise<ScopeList> => ok('projects', { action: 'list' })
  const drafts = async (scope = 'root') =>
    goalDraft.array().parse(await ok('goal-drafts', { action: 'list' }, scope))
  const prepare = async () => {
    const receipt = repairReceipt.parse(await ok('repairs', request))
    assert.equal(receipt.phase, 'ready')
    if (receipt.phase !== 'ready') throw Error('Missing target')
    assert.equal(receipt.id, request.id)
    assert.equal(receipt.root, root.id)
    assert.equal(receipt.project, root.repo)
    assert.equal(receipt.head, head)
    assert.equal(receipt.branch, request.branch)
    return receipt
  }
  function assertSource() {
    assert.equal(run('branch', '--show-current'), 'topic')
    assert.equal(run('rev-parse', 'HEAD'), head)
    assert.equal(run('show', ':tracked.txt'), 'private staged')
    assert.equal(readFileSync(join(source, 'tracked.txt'), 'utf8'), 'private unstaged\n')
    assert.equal(readFileSync(join(source, 'local.tmp'), 'utf8'), 'private untracked')
    assert.equal(run('status', '--porcelain'), 'MM tracked.txt\n?? local.tmp')
  }
  function noJobs() {
    const journals = readdirSync(temp).filter((name) =>
      /^journal\.sqlite(?:\.[0-9a-f]{24})?$/.test(name),
    )
    assert.equal(journals.length, 2)
    for (const name of journals) {
      const sqlite = new DatabaseSync(join(temp, name), { readOnly: true })
      try {
        for (const table of ['jobs', 'goals', 'events', 'session_admissions'])
          assert.equal(sqlite.prepare('SELECT count(*) AS count FROM ' + table).get()?.count, 0)
      } finally {
        sqlite.close()
      }
    }
  }
  return {
    request,
    root,
    row,
    file,
    base,
    head,
    run,
    post,
    ok,
    open,
    reject,
    restart,
    save,
    list,
    projects,
    drafts,
    prepare,
    assertSource,
    noJobs,
  }
}

test('prepare pins the reviewed commit and writes only an approval-gated child draft, replay survives restart', async (t) => {
  const f = await fixture(t)
  assert.deepEqual(await f.list(), [])
  const result = await f.prepare()
  const { target } = result
  const choices = (await f.projects()).choices
  assert.equal(choices.length, 2)
  const child = choices.find((c) => c.id === target)!
  assert.ok(child.path.startsWith(f.base + sep))
  assert.equal(git(child.path, 'branch', '--show-current'), f.request.branch)
  assert.equal(git(child.path, 'rev-parse', 'HEAD'), f.head)
  assert.equal(git(child.path, 'status', '--porcelain'), '')
  assert.equal(readFileSync(join(child.path, 'tracked.txt'), 'utf8'), 'reviewed commit\n')
  assert.deepEqual(await f.ok('repairs', f.open), { target })
  assert.deepEqual(await f.list(), [result])
  assert.deepEqual(await f.list(target), [])
  await f.reject(f.open, target)
  await f.reject(f.request, target)
  assert.deepEqual(await f.drafts(), [])
  const drafts = await f.drafts(target)
  assert.equal(drafts.length, 1)
  const { input } = drafts[0]
  assert.equal(drafts[0].id, f.request.id)
  assert.equal(input.repo, (await f.ok('info', {}, target)).project)
  assert.equal(input.title, f.request.title)
  assert.deepEqual(input.checks, f.request.checks)
  assert.equal(input.write, true)
  assert.equal(input.reviewBuilders, true)
  assert.equal(input.instructions, f.request.instructions)
  assert.deepEqual(input.repair, {
    origin: { workspace: 'root', root: f.root.id, id: f.request.id },
    branch: f.request.branch,
    topic: f.request.topic,
    target,
    replies: f.request.replies,
  })
  assert.doesNotMatch(input.instructions, /private|Original post stays here/)
  assert.equal(input.source, undefined)
  assert.deepEqual(await f.prepare(), result)
  await f.reject({ ...f.request, instructions: 'Changed intent' })
  await f.reject({ ...f.request, id: randomUUID() })
  await f.restart()
  assert.deepEqual(await f.prepare(), result)
  assert.deepEqual(await f.ok('repairs', f.open), { target })
  assert.deepEqual(await f.drafts(target), drafts)
  assert.equal((await f.projects()).choices.length, 2)
  f.assertSource()
  f.noJobs()
})

function edit(draft: GoalDraft, input: GoalDraft['input']) {
  return { action: 'save', id: draft.id, revision: draft.revision, input }
}

function launch(draft: GoalDraft) {
  return { action: 'start', requestId: draft.id, draftRevision: draft.revision, input: draft.input }
}

test('editing a repair preserves its destination, reviewed commits, exact paths and quoted evidence', async (t) => {
  const f = await fixture(t)
  const { target } = await f.prepare()
  const [draft] = await f.drafts(target)
  const { repair } = draft.input
  assert.ok(repair)
  const changed = {
    ...draft.input,
    instructions: 'Updated guidance',
    pipeline: freezeTeam(standard, []),
  }
  const [saved] = goalDraft.array().parse(await f.ok('goal-drafts', edit(draft, changed), target))
  assert.notEqual(saved.revision, draft.revision)
  assert.equal(saved.input.instructions, changed.instructions)
  assert.deepEqual(saved.input.repair, repair)
  await f.reject({ action: 'save', id: randomUUID(), input: saved.input }, target, 'goal-drafts')
  for (const replacement of [
    undefined,
    { ...repair, origin: undefined },
    { ...repair, origin: { ...repair.origin!, workspace: 'b'.repeat(24) } },
    { ...repair, target: 'a'.repeat(24) },
    { ...repair, branch: 'elsewhere' },
    { ...repair, topic: { ...repair.topic, head: 'b'.repeat(40) } },
    { ...repair, topic: { ...repair.topic, paths: [] } },
    { ...repair, replies: [] },
    { ...repair, replies: repair.replies.map((r) => ({ ...r, body: 'Changed evidence' })) },
  ]) {
    const error = await f.reject(
      edit(saved, { ...saved.input, repair: replacement }),
      target,
      'goal-drafts',
    )
    assert.match(error, /repair context/i)
  }
  assert.deepEqual(await f.drafts(target), [saved])
  f.assertSource()
  f.noJobs()
})

test('repair launch requires a saved pipeline and exact request, revision and checkout branch', async (t) => {
  const f = await fixture(t)
  const { target } = await f.prepare()
  const [draft] = await f.drafts(target)
  assert.equal(draft.input.pipeline, undefined)
  assert.match(await f.reject(launch(draft), target, 'goals'), /team|pipeline/i)
  const changed = { ...draft.input, pipeline: freezeTeam(standard, []) }
  const [saved] = goalDraft.array().parse(await f.ok('goal-drafts', edit(draft, changed), target))
  const request = launch(saved)
  for (const mismatch of [
    { requestId: undefined, draftRevision: undefined },
    { requestId: undefined },
    { requestId: randomUUID() },
    { draftRevision: undefined },
    { draftRevision: draft.revision },
    { input: { ...saved.input, repair: undefined } },
  ]) {
    await f.reject({ ...request, ...mismatch }, target, 'goals')
  }
  const child = (await f.projects()).choices.find((c) => c.id === target)!
  git(child.path, 'switch', '-c', 'different')
  assert.equal(git(child.path, 'rev-parse', 'HEAD'), f.head)
  assert.match(await f.reject(request, target, 'goals'), /branch|checkout/i)
  git(child.path, 'switch', f.request.branch)
  git(child.path, 'commit', '--allow-empty', '-m', 'Move repair head')
  assert.notEqual(git(child.path, 'rev-parse', 'HEAD'), f.head)
  assert.match(await f.reject(request, target, 'goals'), /commit|checkout/i)
  assert.deepEqual(await f.drafts(target), [saved])
  f.assertSource()
  f.noJobs()
})

test('a write-capable repair must require explicit Builder approval even for an exact saved request', async (t) => {
  const f = await fixture(t)
  const { target } = await f.prepare()
  let [draft] = await f.drafts(target)
  for (const reviewBuilders of [false, undefined]) {
    const input = {
      ...draft.input,
      pipeline: freezeTeam(standard, []),
      write: true,
      reviewBuilders,
    }
    const updated = await f.ok('goal-drafts', edit(draft, input), target)
    draft = goalDraft.array().parse(updated)[0]
    assert.equal(draft.input.reviewBuilders, reviewBuilders)
    assert.match(await f.reject(launch(draft), target, 'goals'), /approval/i)
    assert.deepEqual(await f.drafts(target), [draft])
  }
  f.assertSource()
  f.noJobs()
})

test('wrong source, changed replies, duplicate evidence and moved refs cannot create a checkout', async (t) => {
  const f = await fixture(t)
  const request = f.request
  await f.reject({ ...request, root: randomUUID() })
  await f.reject({ ...request, topic: { ...request.topic, paths: [] } })
  await f.reject({ ...request, replies: [{ ...request.replies[0], author: 'Changed' }] })
  await f.reject({ ...request, replies: [...request.replies, ...request.replies] })
  await f.save([f.root, { ...f.row, body: 'New evidence' }])
  await f.reject(request)
  await f.save([f.root, { ...f.row, channel: 'other' }])
  await f.reject(request)
  await f.save([f.root, f.row])
  assert.deepEqual(await f.list(), [])
  f.run('branch', '-f', 'main', f.head)
  await f.reject(request)
  assert.deepEqual(
    (await f.list()).map((r) => r.phase),
    ['failed'],
  )
  f.run('branch', '-f', 'main', request.topic.tip)
  await f.reject(request)
  assert.equal((await f.projects()).choices.length, 1)
  assert.equal(f.run('branch', '--list', request.branch), '')
  f.assertSource()
})

test('concurrent prepare requests cannot duplicate a branch or a source receipt', async (t) => {
  const f = await fixture(t)
  const competing = { ...f.request, id: randomUUID() }
  const responses = await Promise.all([f.request, competing].map((body) => f.post('repairs', body)))
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400])
  const winner = responses.findIndex((r) => r.ok)
  const result = repairReceipt.parse(await responses[winner].json())
  assert.equal(result.id, [f.request, competing][winner].id)
  assert.equal(result.phase, 'ready')
  if (result.phase !== 'ready') throw Error('Missing child')
  assert.deepEqual(await f.list(), [result])
  assert.equal((await f.projects()).choices.length, 2)
  assert.deepEqual(
    (await f.drafts(result.target)).map((d) => d.id),
    [result.id],
  )
  f.assertSource()
  f.noJobs()
})

test('a ready receipt never opens a different destination branch at the same commit', async (t) => {
  const f = await fixture(t)
  const result = await f.prepare()
  await f.reject({ ...f.open, root: 'wrong' })
  const child = (await f.projects()).choices.find((c) => c.id === result.target)!
  git(child.path, 'switch', '-c', 'different')
  assert.equal(git(child.path, 'rev-parse', 'HEAD'), f.head)
  await f.reject(f.open)
  assert.deepEqual(await f.list(), [result])
  f.assertSource()
  f.noJobs()
})

test('a failed ready checkpoint retries the existing child and draft without replaying creation', async (t) => {
  const f = await fixture(t)
  const db = new DatabaseSync(f.file)
  try {
    db.exec(
      "CREATE TRIGGER interrupt_ready BEFORE UPDATE ON repair_receipts WHEN NEW.phase='ready' BEGIN SELECT RAISE(ABORT,'injected'); END",
    )
    await f.reject(f.request)
    const rows = await f.list()
    assert.equal(rows.length, 1)
    const [created] = rows
    assert.equal(created.phase, 'created')
    if (created.phase !== 'created') throw Error('Missing child')
    await f.reject(f.open)
    const recovery = { ...f.open, action: 'recover' }
    assert.deepEqual(await f.ok('repairs', recovery), f.request)
    await f.reject(recovery, created.target)
    const drafts = await f.drafts(created.target)
    assert.equal(drafts.length, 1)
    await f.reject({ ...f.request, title: 'Changed retry' })
    db.exec('DROP TRIGGER interrupt_ready')
    await f.save([f.root, { ...f.row, body: 'Changed after checkpoint' }])
    await f.reject(f.request)
    await f.reject(recovery)
    assert.deepEqual(await f.list(), [created])
    await f.save([f.root, f.row])
    await f.restart()
    assert.deepEqual(await f.ok('repairs', recovery), f.request)
    const result = await f.prepare()
    await f.reject(recovery)
    assert.equal(result.target, created.target)
    assert.deepEqual(await f.drafts(created.target), drafts)
    assert.equal((await f.projects()).choices.length, 2)
    f.assertSource()
    f.noJobs()
  } finally {
    db.close()
  }
})

test('fix status pins the originating thread, follows a discarded draft and reads an unopened target without activating it', async (t) => {
  const f = await fixture(t)
  const receipt = await f.prepare()
  const { target } = receipt
  const body = { action: 'progress', id: receipt.id, root: receipt.root, target }
  const status = () => f.ok('repairs', body)
  const draft = { phase: 'draft', checks: f.request.checks.length }
  assert.deepEqual(await status(), draft)
  await f.reject(body, target)
  await f.reject({ ...body, root: 'branch-' + 'a'.repeat(32) })
  await f.reject({ ...body, target: 'f'.repeat(24) })
  await f.reject({ ...body, includeText: true })
  await f.restart()
  const files = () =>
    readdirSync(dirname(f.file))
      .filter((name) => name.startsWith('journal.sqlite.'))
      .sort()
  const before = files()
  assert.deepEqual(await status(), draft)
  assert.deepEqual(files(), before)
  const [row] = await f.drafts(target)
  await f.ok('goal-drafts', { action: 'discard', id: row.id, revision: row.revision }, target)
  assert.deepEqual(await status(), { phase: 'discarded' })
  assert.match(await f.reject(f.open), /discarded/)
  await f.restart()
  assert.deepEqual(await status(), { phase: 'discarded' })
  await f.save([])
  assert.deepEqual(await status(), { phase: 'unavailable' })
  f.assertSource()
  f.noJobs()
})

test('project inbox reads across threads without activating targets and keeps an unavailable sibling isolated', async (t) => {
  const f = await fixture(t)
  const query = { action: 'inbox', project: f.root.repo }
  const read = () => f.ok('repairs', query)
  assert.deepEqual(await read(), { rows: [] })
  const first = await f.prepare()
  const topic = { ...f.request.topic, paths: [] }
  const second = branchPost([], {
    project: f.root.repo,
    topic,
    note: 'Private discussion',
    channel: 'payments',
  })
  await f.save([f.root, f.row, second])
  const next = await f.ok('repairs', {
    ...f.request,
    topic,
    root: second.id,
    id: randomUUID(),
    branch: 'fix/rewards',
    title: 'Fix rewards',
    replies: [],
  })
  const body = await read()
  assert.equal(body.rows.length, 2)
  assert.doesNotMatch(
    JSON.stringify(body),
    /Private discussion|Fix the regression|regression path|tracked\.txt|journal\.sqlite|Verify rollback/,
  )
  for (const [receipt, channel] of [
    [first, 'review'],
    [next, 'payments'],
  ] as const) {
    assert.deepEqual(
      body.rows.find((r: { channel: string }) => r.channel === channel),
      { receipt, channel, progress: { phase: 'draft', checks: 1 } },
    )
  }
  await f.reject(query, first.target)
  assert.deepEqual(await f.ok('repairs', { ...f.open, channel: 'review' }), {
    target: first.target,
  })
  await f.reject({ ...f.open, channel: 'payments' })
  await f.reject({ ...query, target: first.target })
  await f.reject({ ...query, before: { updated: 0, id: 'no' } })
  await f.reject({ ...query, project: query.project.toUpperCase() })
  const childProject = (await f.ok('info', {}, first.target)).project
  assert.deepEqual(await f.ok('repairs', { ...query, project: childProject }, first.target), {
    rows: [],
  })
  const path = (await f.projects()).choices.find((c) => c.id === first.target)!.path
  await f.restart()
  const files = () =>
    readdirSync(dirname(f.file))
      .filter((name) => name.startsWith('journal.sqlite.'))
      .sort()
  const before = files()
  assert.deepEqual(await read(), body)
  assert.deepEqual(files(), before)
  git(path, 'switch', '-c', 'elsewhere')
  const mixed = await read()
  assert.deepEqual(mixed.rows.find((r: { channel: string }) => r.channel === 'review').progress, {
    phase: 'unavailable',
  })
  assert.deepEqual(mixed.rows.find((r: { channel: string }) => r.channel === 'payments').progress, {
    phase: 'draft',
    checks: 1,
  })
  await f.save([f.root, f.row])
  const detached = await read()
  await f.reject({ action: 'open', root: second.id, id: next.id, channel: 'payments' })
  assert.deepEqual(
    detached.rows.find((r: { channel?: string }) => !r.channel),
    { receipt: next, progress: { phase: 'unavailable' } },
  )
  assert.deepEqual(files(), before)
  f.assertSource()
})
