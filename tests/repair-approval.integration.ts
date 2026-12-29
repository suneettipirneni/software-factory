import { DatabaseSync } from 'node:sqlite'
import { identity } from '../server/scopes.ts'
import { checkoutOverride } from '../server/db/checkoutOverride.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  statSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { startFactory } from '../server/service.ts'
import { goalDraft } from '../shared/goalDrafts.ts'
import { goalPhase, type Goal } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'
import type { RepairProof, RepairReview } from '../shared/repairChanges.ts'
import { repairReceipt } from '../shared/repairReceipt.ts'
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
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      encoding: 'utf8',
      stdio: 'pipe',
    },
  ).trimEnd()
}

async function workspace(t: TestContext) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-repair-approval-')))
  const source = join(temp, 'source')
  const base = join(temp, 'trees')
  const prior = {
    FACTORY_DB: process.env.FACTORY_DB,
    FACTORY_PROJECTS: process.env.FACTORY_PROJECTS,
  }
  let service: Awaited<ReturnType<typeof startFactory>>
  t.after(() => {
    service?.close()
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(temp, { recursive: true, force: true })
  })
  process.env.FACTORY_DB = join(temp, 'journal.sqlite')
  process.env.FACTORY_PROJECTS = ''
  mkdirSync(source)
  const run = (...args: string[]) => git(source, ...args)
  const file = join(source, 'tracked.txt')
  run('init', '-b', 'main')
  writeFileSync(file, 'baseline\n')
  run('add', 'tracked.txt')
  run('commit', '-m', 'Initial')
  const tip = run('rev-parse', 'HEAD')
  run('switch', '-c', 'topic')
  writeFileSync(file, 'reviewed\n')
  run('commit', '-am', 'Review')
  const topic = {
    branch: 'refs/heads/topic',
    head: run('rev-parse', 'HEAD'),
    base: 'refs/heads/main',
    tip,
    ancestor: tip,
    paths: ['tracked.txt'],
  }
  const root = branchPost([], {
    project: 'local/source',
    topic,
    channel: 'review',
    note: 'Fix regression',
  })
  service = await startFactory(source, 0, resolve('dist'), resolve('tests/fixtures/codex'), 0, base)
  let pin = ''
  const post = (scope: string, api: string, body: unknown, revision?: string) =>
    fetch(service.url + '/api/' + api, {
      method: 'POST',
      headers: {
        Origin: service.url,
        'Sec-Fetch-Site': 'same-origin',
        'X-Factory': '1',
        'Content-Type': 'application/json',
        'X-Factory-Workspace': scope,
        ...(pin && { 'X-Factory-Root': pin }),
        ...(revision && { 'X-Factory-Revision': revision }),
      },
      body: JSON.stringify(body),
    })
  async function ok(scope: string, api: string, body: unknown, revision?: string) {
    const response = await post(scope, api, body, revision)
    const data = await response.json()
    assert.equal(response.status, 200, api + ' ' + JSON.stringify(data))
    return data
  }
  async function state(scope: string) {
    const response = await post(scope, 'state', {})
    assert.equal(response.status, 200)
    return {
      tags: JSON.parse(response.headers.get('X-Factory-Revisions')!),
      data: await response.json(),
    }
  }
  pin = (await ok('root', 'info', {})).rootPin
  await ok(
    'root',
    'state',
    { key: 'team', value: [root] },
    (await state('root')).tags.team ?? 'missing',
  )
  const receipt = repairReceipt.parse(
    await ok('root', 'repairs', {
      action: 'prepare',
      id: randomUUID(),
      root: root.id,
      topic,
      branch: 'repair/topic',
      title: 'Fix regression',
      instructions: 'Verify this change',
      checks: ['Fixture verification passed'],
      replies: [],
    }),
  )
  assert.ok(receipt.phase === 'ready')
  const { target } = receipt
  const cwd: string = (await ok(target, 'info', {})).cwd
  assert.ok(cwd.startsWith(base + sep))
  const draft = goalDraft.array().parse(await ok(target, 'goal-drafts', { action: 'list' }))[0]
  const saved = goalDraft.array().parse(
    await ok(target, 'goal-drafts', {
      action: 'save',
      id: draft.id,
      revision: draft.revision,
      input: { ...draft.input, pipeline: freezeTeam(standard, []) },
    }),
  )[0]
  const goals = async (request: unknown): Promise<Goal[]> => ok(target, 'goals', request)
  const [launched] = await goals({
    action: 'start',
    requestId: saved.id,
    draftRevision: saved.revision,
    input: saved.input,
  })
  assert.equal(launched.repair?.target, target)
  async function restart() {
    service.close()
    service = await startFactory(
      source,
      0,
      resolve('dist'),
      resolve('tests/fixtures/codex'),
      0,
      base,
    )
    pin = ''
    pin = (await ok('root', 'info', {})).rootPin
  }
  return { post, ok, state, goals, launched, target, cwd, file, restart }
}

// The fixture Reviewer requests a second cycle. Approve only the exact Builder
// proposal and server-observed checkout for each cycle, never a fabricated job.
async function finish({ goals, launched, target, ok }: Awaited<ReturnType<typeof workspace>>) {
  const deadline = Date.now() + 20000
  const approvals = new Set<string>()
  while (Date.now() < deadline) {
    const goal = (await goals({ action: 'list' })).find((g) => g.id === launched.id)!
    const phase = goalPhase(goal)
    switch (phase) {
      case 'working':
      case 'ready':
        await delay(30)
        break
      case 'approval': {
        const proposal = goal.proposal!.id
        assert.ok(!approvals.has(proposal))
        approvals.add(proposal)
        const { revision } = await ok(target, 'builder-checkout', { proposal })
        await goals({ action: 'approve-builder', id: goal.id, proposal, checkout: revision })
        break
      }
      case 'review':
        assert.equal(approvals.size, 2)
        return goal
      default:
        assert.fail('Unexpected fixture goal phase ' + phase + ' ' + goal.note)
    }
  }
  assert.fail('Timed out waiting for final repair review')
}

test('final repair approval binds the actual Reviewer to current bytes, selected files and exclusions', async (t) => {
  const f = await workspace(t)
  const { cwd, target, post, ok, state } = f
  const goal = await finish(f)
  const progress = () =>
    ok('root', 'repairs', {
      action: 'progress',
      id: goal.requestId,
      root: goal.repair!.origin!.root,
      target,
    })
  assert.equal((await progress()).phase, 'review')
  const final = goal.steps.at(-1)!
  assert.equal(final.role, 'Reviewer')
  assert.equal(final.outcome, 'completed')
  const delivery = (revision: string) => ({
    action: 'download',
    id: goal.id,
    head: goal.repair!.topic.head,
    revision,
  })
  const deliver = (revision: string) => ok(target, 'repair-delivery', delivery(revision))
  const stage = (revision: string, branch = 'deliver/final') => ({
    ...delivery(revision),
    action: 'stage',
    attempt: randomUUID(),
    branch,
  })
  const approval = {
    id: final.id,
    job: final.job,
    goal: goal.id,
    repo: goal.repo,
    title: goal.title,
    branch: goal.repair!.branch,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Done',
    decision: 'Approved',
    outcome: 'completed',
    following: false,
    seconds: 0,
    entries: [],
    evidence: final.summary,
    acceptance: goal.checks.map((text) => ({ text, done: true })),
  }
  assert.ok(approval.evidence)
  const { tags, data } = await state(target)
  const revision = tags.tasks ?? 'missing'
  const save = (repairProof?: RepairProof, scope = target, version = revision) =>
    post(scope, 'state', { key: 'tasks', value: [{ ...approval, repairProof }] }, version)
  async function denied(res: Promise<Response>, reason?: RegExp) {
    const response = await res
    const result = await response.json()
    assert.equal(response.status, 400, JSON.stringify(result))
    assert.ok(result.error && result.error !== 'Unknown action')
    if (reason) assert.match(result.error, reason)
  }
  const read = (selected: string[] = []): Promise<RepairReview> =>
    ok(target, 'repair-changes', { id: goal.id, selected })
  const proof = (review: RepairReview, acknowledged = false): RepairProof => ({
    revision: review.revision,
    selected: review.additions.map((file) => file.id),
    acknowledged,
  })
  const write = (path: string, content: string) => writeFileSync(join(cwd, path), content)
  write('tracked.txt', 'fixed A\n')
  const first = await read()
  assert.match(first.files[0].patch, /\+fixed A/)
  assert.match(first.revision, /^[a-f0-9]{64}$/)
  await denied(post('root', 'repair-changes', { id: goal.id, selected: [] }))
  await denied(save(proof(first), 'root', (await state('root')).tags.tasks ?? 'missing'))
  await denied(save(), /repair changes/i)
  write('tracked.txt', 'fixed B\n')
  await denied(save(proof(first, true)), /repair changed/i)
  const second = await read()
  assert.notEqual(second.revision, first.revision)
  write('new.txt', 'only on request\n')
  await denied(save(proof(second, true)), /repair changed/i)
  const unselected = await read()
  assert.deepEqual(unselected.additions, [])
  assert.doesNotMatch(JSON.stringify(unselected), /only on request/)
  assert.equal(unselected.untracked.length, 1)
  const item = unselected.untracked[0]
  assert.match(item.id, /^[a-f0-9]{64}$/)
  assert.equal(item.path, 'new.txt')
  await denied(save(proof(unselected)), /acknowledge/i)
  await denied(post(target, 'repair-changes', { id: goal.id, selected: ['f'.repeat(64)] }))
  const selected = await read([item.id])
  assert.equal(selected.additions[0].id, item.id)
  assert.match(selected.additions[0].patch, /only on request/)
  await denied(save({ ...proof(selected, true), selected: [] }), /repair changed/i)
  write('new.txt', 'changed preview\n')
  await denied(save(proof(selected, true)), /repair changed/i)
  const current = await read()
  const reviewed = await read([current.untracked[0].id])
  git(cwd, 'switch', '-c', 'same-head')
  await denied(save(proof(reviewed)), /branch or HEAD/i)
  assert.deepEqual(await progress(), { phase: 'unavailable' })
  git(cwd, 'switch', goal.repair!.branch)
  assert.deepEqual((await state(target)).data.tasks, data.tasks)
  // Selecting every visible file needs no acknowledgement unless other paths
  // are excluded. A hidden file never discloses its name or contents.
  const complete = await read([item.id])
  await denied(post(target, 'repair-delivery', delivery(complete.revision)))
  const accepted = await save(proof(complete))
  assert.equal(accepted.status, 200, await accepted.text())
  const confirmed = await state(target)
  assert.deepEqual(confirmed.data.tasks[0].repairProof, proof(complete))
  const view = await progress()
  assert.equal(view.phase, 'approved')
  assert.equal(view.included, 1)
  assert.equal(view.revision, complete.revision)
  assert.equal(view.verified, 1)
  assert.doesNotMatch(
    JSON.stringify(view),
    /regression|tracked.txt|summary|evidence|prompt|instructions/i,
  )
  const release = delivery(complete.revision)
  await denied(post('root', 'repair-delivery', release))
  await denied(post(target, 'repair-delivery', { ...release, selected: [] }))
  await denied(post(target, 'repair-delivery', { ...release, patch: 'untrusted patch' }))
  await denied(post(target, 'repair-delivery', { ...release, head: '1'.repeat(40) }))
  await denied(post(target, 'repair-delivery', delivery('0'.repeat(64))))
  await denied(post(target, 'projects', stage(complete.revision)))
  const result = await deliver(complete.revision)
  assert.deepEqual(result, {
    ...release,
    patch: complete.files[0].patch + complete.additions[0].patch,
  })
  assert.match(result.patch, /changed preview/)
  write('.env', 'hidden fixture value')
  await denied(post(target, 'repair-delivery', stage(complete.revision)))
  assert.equal(git(cwd, 'branch', '--list', 'deliver/final'), '')
  const latest = await read([item.id])
  assert.equal(latest.hidden, 1)
  assert.doesNotMatch(JSON.stringify(latest), /\.env|hidden fixture value/)
  await denied(save(proof(latest), target, confirmed.tags.tasks), /acknowledge/i)
  const acknowledged = await save(proof(latest, true), target, confirmed.tags.tasks)
  assert.equal(acknowledged.status, 200, await acknowledged.text())
  const saved = await state(target)
  const [row] = saved.data.tasks
  assert.deepEqual(row.repairProof, proof(latest, true))
  const approvedPatch = await deliver(latest.revision)
  assert.equal(approvedPatch.patch, result.patch)
  assert.doesNotMatch(JSON.stringify(approvedPatch), /hidden fixture value|\.env/)
  const attempts = await Promise.all(
    [1, 2].map(() => post(target, 'repair-delivery', stage(latest.revision))),
  )
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 400])
  const staged = await attempts.find((r) => r.ok)!.json()
  assert.equal(staged.result.phase, 'staged')
  assert.equal(staged.checkout.branch, 'deliver/final')
  assert.equal(staged.checkout.head, release.head)
  const dest = staged.checkout.path
  assert.equal(git(dest, 'rev-parse', 'HEAD'), release.head)
  assert.equal(git(dest, 'diff', '--cached', '--name-only'), 'new.txt\ntracked.txt')
  assert.equal(git(dest, 'diff'), '')
  assert.equal(git(dest, 'show', ':tracked.txt'), 'fixed B')
  assert.equal(git(dest, 'show', ':new.txt'), 'changed preview')
  assert.equal(git(dest, 'status', '--porcelain'), 'A  new.txt\nM  tracked.txt')
  assert.equal(git(cwd, 'diff', '--cached'), '')
  assert.equal(readFileSync(join(cwd, 'new.txt'), 'utf8'), 'changed preview\n')
  assert.deepEqual((await state(target)).data.tasks, saved.data.tasks)

  const binding = { goal: goal.id, head: release.head }
  const list = { ...binding, action: 'list' }
  const history = () => ok(target, 'delivery-history', list)
  const initial = await history()
  assert.equal(initial.source, target)
  assert.equal(initial.rows.length, 2)
  assert.doesNotMatch(
    JSON.stringify(initial),
    /expected|new.txt|hidden fixture value|tracked.txt|patch|path/,
  )
  const receipt = initial.rows.find((r: { attempt: string }) => r.attempt === staged.attempt)
  assert.equal(receipt.target, staged.checkout.id)
  assert.equal(receipt.count, 2)
  assert.equal(receipt.phase, 'staged')
  assert.equal(
    initial.rows.find((r: { attempt: string }) => r.attempt !== staged.attempt).phase,
    'failed',
  )
  const check = { ...binding, action: 'check', attempt: receipt.attempt, updated: receipt.updated }
  const inspect = () => ok(target, 'delivery-history', check)
  assert.deepEqual(await inspect(), { row: receipt, status: 'matches' })
  const pin = {
    project: 'local/source',
    root: goal.repair!.origin!.root,
    id: goal.requestId,
    target,
    head: release.head,
    revision: latest.revision,
  }
  const teamList = { ...pin, action: 'list' }
  const teamCheck = { ...pin, action: 'check', attempt: receipt.attempt, updated: receipt.updated }
  const fromTeam = () => ok('root', 'team-deliveries', teamCheck)
  const counts = await progress()
  assert.deepEqual(counts.deliveries, { staged: 1, attention: 1, more: false })
  assert.doesNotMatch(JSON.stringify(counts), /deliver\/final|target|attempt|new.txt/)
  const teamPage = await ok('root', 'team-deliveries', teamList)
  assert.equal(teamPage.rows.length, 2)
  assert.doesNotMatch(
    JSON.stringify(teamPage.rows),
    /expected|goal|source|\.env|tracked.txt|patch|path|hidden fixture value/,
  )
  assert.equal((await fromTeam()).status, 'matches')
  await denied(post(target, 'team-deliveries', teamList))
  for (const invalid of [
    { project: 'local/extra' },
    { root: 'other' },
    { id: randomUUID() },
    { target: receipt.target },
    { head: '0'.repeat(40) },
    { revision: '0'.repeat(64) },
    { attempt: randomUUID() },
    { updated: 0 },
    { goal: goal.id },
  ]) {
    await denied(post('root', 'team-deliveries', { ...teamCheck, ...invalid }))
  }
  for (const fields of [
    { attempt: randomUUID() },
    { head: '0'.repeat(40) },
    { goal: randomUUID() },
    { updated: 0 },
    { target: receipt.target },
  ]) {
    await denied(post(target, 'delivery-history', { ...check, ...fields }))
  }
  await denied(post('root', 'delivery-history', list))
  await denied(post('root', 'delivery-history', check))
  await denied(
    post(target, 'repair-delivery', {
      ...stage(latest.revision, 'deliver/duplicate'),
      attempt: receipt.attempt,
    }),
  )
  assert.equal(git(cwd, 'branch', '--list', 'deliver/duplicate'), '')
  git(cwd, 'worktree', 'lock', dest)
  assert.equal((await inspect()).status, 'unavailable')
  assert.equal((await fromTeam()).status, 'unavailable')
  git(cwd, 'worktree', 'unlock', dest)
  git(dest, 'switch', '-c', 'other/branch')
  assert.equal((await inspect()).status, 'unavailable')
  assert.equal((await fromTeam()).status, 'unavailable')
  git(dest, 'switch', 'deliver/final')
  writeFileSync(join(dest, 'new.txt'), 'edited later\n')
  assert.equal((await inspect()).status, 'changed')
  assert.equal((await fromTeam()).status, 'changed')
  git(dest, 'add', 'new.txt')
  assert.equal((await inspect()).status, 'changed')
  assert.equal((await fromTeam()).status, 'changed')
  assert.deepEqual(await history(), initial)

  // Fail after Git has applied the approved change. A restart must show the
  // historical uncertainty and independently check the already saved target.
  const journal = new DatabaseSync(checkoutOverride(target, cwd, identity(cwd)!)!)
  const uncertain = stage(latest.revision, 'deliver/uncertain')
  try {
    journal.exec(
      "CREATE TRIGGER stop_finish BEFORE UPDATE ON delivery_receipts WHEN new.phase='staged' BEGIN SELECT RAISE(ABORT, 'full'); END",
    )
    await denied(
      post(target, 'repair-delivery', uncertain),
      /^Could not confirm delivery\. Inspect Delivery history and Projects & worktrees before retrying\.$/,
    )
    journal.exec('DROP TRIGGER stop_finish')
  } finally {
    journal.close()
  }
  await f.restart()
  const cold = checkoutOverride(target, cwd, identity(cwd)!)!
  const original = readFileSync(cold)
  const stamp = statSync(cold, { bigint: true }).ctimeNs
  await denied(post(target, 'team-deliveries', teamList))
  assert.deepEqual((await progress()).deliveries, { staged: 1, attention: 2, more: false })
  assert.equal((await ok('root', 'team-deliveries', teamList)).rows.length, 3)
  assert.equal((await fromTeam()).status, 'changed')
  assert.deepEqual(readFileSync(cold), original)
  assert.equal(statSync(cold, { bigint: true }).ctimeNs, stamp)
  for (const suffix of ['-wal', '-shm', '-journal']) assert.equal(existsSync(cold + suffix), false)
  const [interrupted] = (await history()).rows
  assert.equal(interrupted.attempt, uncertain.attempt)
  assert.equal(interrupted.phase, 'created')
  assert.ok(interrupted.target)
  const again = () =>
    ok(target, 'delivery-history', {
      ...check,
      attempt: interrupted.attempt,
      updated: interrupted.updated,
    })
  assert.deepEqual(await again(), { row: interrupted, status: 'matches' })
  await denied(post(target, 'repair-delivery', uncertain))
  assert.equal((await history()).rows.length, 3)
  assert.equal((await inspect()).status, 'changed')
  assert.equal((await fromTeam()).status, 'changed')
  write('tracked.txt', 'unrelated later edit\n')
  await denied(post(target, 'repair-delivery', delivery(latest.revision)))
  await denied(post(target, 'repair-delivery', stage(latest.revision, 'deliver/stale')))
  assert.equal(git(cwd, 'branch', '--list', 'deliver/stale'), '')
  await denied(save(undefined, target, saved.tags.tasks), /repair changes/i)
  const replay = await post(target, 'state', { key: 'tasks', value: [row] }, saved.tags.tasks)
  assert.equal(replay.status, 200, await replay.text())
  assert.equal((await progress()).acknowledged, true)
  const reopen = await post(
    target,
    'state',
    {
      key: 'tasks',
      value: [{ ...row, stage: 'Review', decision: undefined, repairProof: undefined }],
    },
    saved.tags.tasks,
  )
  assert.equal(reopen.status, 200, await reopen.text())
  const pending = await progress()
  assert.equal(pending.phase, 'review')
  assert.equal(pending.revision, undefined)
  assert.equal(pending.deliveries, undefined)
  await denied(post('root', 'team-deliveries', teamList))
  await denied(post('root', 'team-deliveries', teamCheck))
  assert.equal((await again()).status, 'matches')
  assert.deepEqual((await history()).rows[0], interrupted)
  write('tracked.txt', 'fixed B\n')
  assert.equal((await read([item.id])).revision, latest.revision)
  await denied(post(target, 'repair-delivery', delivery(latest.revision)))
  await denied(post('root', 'team-deliveries', teamCheck))
  assert.equal(readFileSync(f.file, 'utf8'), 'reviewed\n')
})
