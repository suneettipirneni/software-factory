import { reviewItems } from '../src/production/reviews.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { openStore } from '../server/storage.ts'
import { productionService } from '../server/production/service.ts'
import { applyBoard, emptyBoard, landingBlocker, reconcileBoard } from '../shared/board.ts'
import { landingPlatforms } from '../shared/production/lander.ts'
import type { ProductionState, Ticket } from '../shared/production/contracts.ts'
import type { Candidate, CandidateEvidence } from '../shared/production/candidates.ts'
import { dispatch } from '../server/production/operations.ts'
import { taskBrief } from '../server/production/lead.ts'
import { preview } from '../server/production/preview.ts'
import {
  createLanding,
  enqueueLanding,
  prepareLanding,
  recordLanding,
} from '../server/production/lander.ts'
import { approve, eligibleForApproval, prepareApproval } from '../server/production/approval.ts'

const models = ['one', 'two', 'three', 'four']
const verify = 'node --test'
const patch =
  'diff --git a/change.txt b/change.txt\nnew file mode 100644\n--- /dev/null\n+++ b/change.txt\n@@ -0,0 +1 @@\n+approved\n'

// Fixture evidence exercises the policy. The Git operations use real temporary repositories.
function checks(candidate: Candidate, round = 1): CandidateEvidence[] {
  return [candidate, 2, 3].map((slot) => ({
    candidate,
    round,
    model: models[slot],
    role: slot < 2 ? 'builder' : 'reviewer',
    command: slot < 2 ? verify : 'cd ' + (slot === 2 + candidate ? 'A' : 'B') + ' && ' + verify,
    exitCode: 0,
    output: '# pass 1\n# fail 0',
  }))
}
function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-approval-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@localhost',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim()
  git('init', '-q', '-b', 'test')
  writeFileSync(join(cwd, 'tracked'), 'original')
  git('add', 'tracked')
  git('commit', '-qm', 'baseline')
  const base = git('rev-parse', 'HEAD')
  const ticket: Ticket = {
    id: crypto.randomUUID(),
    phase: 'queued',
    conversational: true,
    title: 'Keep the draft',
    base,
    verify,
    models: [...models],
    goal: 'Avoid dropped edits',
    principle: 'Save drafts',
    claim: 'Save across restart',
    source: 'Goal',
    sources: ['Goal'],
    result: {
      verdict: 'winner',
      winner: 0,
      rounds: 1,
      assessment: 'Passing',
      patch,
      evidence: checks(0),
    },
  }
  const state: ProductionState = {
    revision: 1,
    history: [],
    skills: {
      'design-principles': 'Save drafts',
      'project-goals': 'Avoid dropped edits',
      'empirical-research': 'Restart tests',
    },
    tickets: [ticket],
    trials: [],
    landing: enqueueLanding(createLanding(), {
      id: ticket.id,
      title: ticket.title,
      base,
      verify,
      patch,
    }),
  }
  return { cwd, git, base, ticket, state }
}

test('prepare leaves checkout unchanged and explicit approval fast-forwards once after reload', (t) => {
  const { cwd, git, base, state, ticket } = fixture(t)
  prepareApproval(cwd, state, ticket)
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.equal(git('status', '--porcelain'), '')
  const { commit, branch } = ticket.approval!
  assert.equal(branch, 'refs/heads/test')
  assert.equal(git('rev-parse', commit + '^'), base)
  assert.throws(() => prepareApproval(cwd, state, ticket), /already/)
  assert.throws(() => approve(cwd, state, ticket, base), /Stale/)
  const saved: ProductionState = JSON.parse(JSON.stringify(state))
  const item = saved.tickets[0]
  approve(cwd, saved, item, commit)
  assert.equal(git('rev-parse', 'HEAD'), commit)
  assert.equal(readFileSync(join(cwd, 'change.txt'), 'utf8'), 'approved\n')
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(item.phase, 'landed')
  assert.equal(item.approval, undefined)
  assert.equal(saved.landing.queue.length, 0)
  assert.equal(saved.history[0].outcome, 'landed')
  assert.throws(() => approve(cwd, saved, item, commit))
  assert.throws(() => approve(cwd, state, ticket, commit), /checkout changed/)
})

test('different ties, bad checks, non-conversational, audit, budget and competing batches fail closed', (t) => {
  const { cwd, git, base, state, ticket } = fixture(t)
  const result = ticket.result!
  function reject() {
    assert.equal(eligibleForApproval(state, ticket), false)
    assert.throws(() => prepareApproval(cwd, state, ticket))
    assert.equal(ticket.approval, undefined)
  }
  delete ticket.conversational
  reject()
  ticket.conversational = true
  ticket.audit = true
  reject()
  delete ticket.audit
  ticket.budget = { name: 'start', maxMs: 3 }
  reject()
  delete ticket.budget
  result.evidence = []
  reject()
  for (const bad of [
    { exitCode: 1 },
    { output: '# pass 0' },
    { command: 'cd A && npm test' },
    { model: models[2] },
    { regression: 'too slow' },
  ]) {
    result.evidence = checks(0)
    Object.assign(result.evidence[2], bad)
    reject()
  }
  result.evidence = checks(0)
  result.verdict = 'tie'
  result.winner = null
  result.patch = ''
  result.alternatives = [patch, 'different']
  reject()
  result.alternatives = [patch, patch]
  reject()
  result.evidence.push(...checks(1))
  assert.ok(eligibleForApproval(state, ticket))
  const alone = state.landing
  state.landing = enqueueLanding(alone, { ...alone.queue[0], id: 'extra' })
  reject()
  state.landing = prepareLanding(cwd, alone)
  reject()
  state.landing = alone
  prepareApproval(cwd, state, ticket)
  approve(cwd, state, ticket, ticket.approval!.commit)
  assert.notEqual(git('rev-parse', 'HEAD'), base)
})

test('correction needs both fresh reviewers and the builder who last changed the winning patch', (t) => {
  const { state, ticket } = fixture(t)
  const result = ticket.result!
  result.rounds = 2
  assert.equal(eligibleForApproval(state, ticket), false)
  result.evidence.push(...checks(0, 2).slice(1))
  assert.equal(eligibleForApproval(state, ticket), true)
  result.evidence[1].exitCode = 1
  assert.equal(eligibleForApproval(state, ticket), false)
  result.evidence.push(checks(0, 2)[0])
  assert.equal(eligibleForApproval(state, ticket), true)
})

test('reject dirty, staged, untracked, ignored collision and hidden-index changes without overwriting work', (t) => {
  const { cwd, git, base, state, ticket } = fixture(t)
  prepareApproval(cwd, state, ticket)
  const apply = () => approve(cwd, state, ticket, ticket.approval!.commit)
  writeFileSync(join(cwd, 'tracked'), 'mine')
  assert.throws(apply, /clean/)
  git('add', 'tracked')
  assert.throws(apply, /clean/)
  writeFileSync(join(cwd, 'tracked'), 'original')
  git('add', 'tracked')
  git('update-index', '--assume-unchanged', 'tracked')
  assert.throws(apply, /clean/)
  git('update-index', '--no-assume-unchanged', 'tracked')
  writeFileSync(join(cwd, 'change.txt'), 'private')
  assert.throws(apply, /clean/)
  writeFileSync(join(cwd, '.git/info/exclude'), 'change.txt\n')
  assert.throws(apply)
  assert.equal(readFileSync(join(cwd, 'change.txt'), 'utf8'), 'private')
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.equal(ticket.phase, 'queued')
})

test('reject branch switch, altered evidence or patch, and divergent checkout', (t) => {
  const { cwd, git, state, ticket } = fixture(t)
  prepareApproval(cwd, state, ticket)
  const apply = () => approve(cwd, state, ticket, ticket.approval!.commit)
  git('switch', '-qc', 'other')
  assert.throws(apply, /checkout changed/)
  git('switch', '-q', 'test')
  ticket.claim = 'Different request'
  assert.throws(apply, /does not match/)
  ticket.claim = 'Save across restart'
  ticket.result!.patch = state.landing.queue[0].patch = patch.replace('approved', 'changed')
  assert.throws(apply, /does not match/)
  ticket.result!.patch = state.landing.queue[0].patch = patch
  git('commit', '--allow-empty', '-qm', 'other work')
  assert.throws(apply, /checkout changed/)
  assert.equal(ticket.phase, 'queued')
  assert.equal(state.history.length, 0)
})

test('only the approved local handover restores a landed preview, even after later commits', (t) => {
  const { cwd, state, ticket, git } = fixture(t)
  const html = '<h1>Booking calendar</h1>'
  ticket.result!.patch = state.landing.queue[0].patch = patch
    .replaceAll('change.txt', 'index.html')
    .replace('+approved', '+' + html)
  prepareApproval(cwd, state, ticket)
  const prepared = { ...ticket.approval! }
  assert.equal(preview(cwd, ticket), html + '\n')
  approve(cwd, state, ticket, prepared.commit)
  assert.deepEqual(ticket.handover, prepared)
  assert.equal(ticket.approval, undefined)
  writeFileSync(join(cwd, 'index.html'), '<h1>Later work</h1>')
  git('commit', '-qam', 'Later work')
  const restored: Ticket = JSON.parse(JSON.stringify(ticket))
  assert.equal(preview(cwd, restored), html + '\n')
  assert.equal(preview(cwd, { ...restored, handover: undefined }), undefined)
  assert.equal(preview(cwd, { ...restored, phase: 'returned' }), undefined)
  assert.equal(preview(cwd, { ...restored, phase: 'queued' }), undefined)
})

function pendingRelease(t: TestContext, cwd: string, state: ProductionState) {
  const previous = process.env.FACTORY_DB
  process.env.FACTORY_DB = ':memory:'
  const project = 'local/' + basename(cwd)
  const storage = openStore(cwd, ':memory:')
  const service = productionService({
    cwd,
    storage,
    binary: 'unused',
    check() {},
    catalog: async () => [],
  })
  t.after(() => {
    service.close()
    storage.close()
    if (previous === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = previous
  })
  storage.saveProduction(project, state)
  const linked = state.tickets[0].boardSnapshot
  const start = linked
    ? applyBoard(emptyBoard(), { type: 'create', ...linked }, [], 0, 'You')
    : emptyBoard()
  let board = reconcileBoard(start, state.tickets, [], 1)
  board = applyBoard(
    board,
    { type: 'create', title: 'Separate work', blocked: 'Unrelated' },
    [],
    2,
    'You',
  )
  return {
    read: () => storage.readProduction(project)!,
    act: (action: unknown) => service.handle({ project, revision: state.revision, action }),
    hold(id: string, blocked: string | null) {
      board = applyBoard(
        board,
        { type: 'update', id, changes: { blocked, description: 'Planning notes' } },
        [],
        3,
        'You',
      )
      storage.saveBoard(project, { board, receipts: [] })
    },
  }
}

test('a late board blocker holds the prepared commit until cleared without invalidating the approval', (t) => {
  const { cwd, git, base, state, ticket } = fixture(t)
  prepareApproval(cwd, state, ticket)
  const commit = ticket.approval!.commit
  const { act, hold, read } = pendingRelease(t, cwd, state)
  const release = () => act({ type: 'approve', id: ticket.id, commit })
  const saved = read()
  hold('ISS-1', 'Hold for fire code')
  assert.throws(release, /blocker on ISS-1/)
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.deepEqual(read(), saved)
  hold('ISS-1', null)
  release()
  assert.equal(git('rev-parse', 'HEAD'), commit)
  assert.equal(read().tickets[0].phase, 'landed')
})

test('changing the linked brief alone holds the old candidate even after clearing a blocker', (t) => {
  const { cwd, git, base, state, ticket } = fixture(t)
  ticket.boardIssue = 'ISS-1'
  ticket.boardSnapshot = {
    title: 'Check in guests',
    description: 'Limit the room to three guests.',
  }
  prepareApproval(cwd, state, ticket)
  const commit = ticket.approval!.commit
  const { act, hold, read } = pendingRelease(t, cwd, state)
  const saved = read()
  hold('ISS-1', null)
  // The client saw a different revision when it opened the form.
  assert.throws(
    () =>
      act({
        type: 'steer',
        id: ticket.id,
        commit,
        changes: 'Recheck the new limit.',
        revisedBrief: {
          title: ticket.boardSnapshot!.title,
          description: 'Limit the room to five guests.',
        },
      }),
    /changed again/,
  )
  assert.throws(() => act({ type: 'approve', id: ticket.id, commit }), /ISS-1 changed/)
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.deepEqual(read(), saved)
})

for (const revised of [false, true]) {
  test(`revision ${revised ? 'uses the reviewed' : 'retains the original'} brief and requires fresh QA`, (t) => {
    const { cwd, base, state, ticket } = fixture(t)
    const original = { title: 'Check in guests', description: 'Three guests.' }
    const updated = { ...original, description: 'Five guests.' }
    ticket.boardIssue = 'ISS-1'
    ticket.boardSnapshot = original
    ticket.acceptance = { candidate: 0, ready: true, summary: 'Checked three guests.' }
    ticket.qaBrowser = { run: 'old', candidate: 0, live: false, actions: 3, verdict: 'passed' }
    prepareApproval(cwd, state, ticket)
    const next = dispatch(
      state,
      {
        type: 'steer',
        id: ticket.id,
        commit: ticket.approval!.commit,
        changes: 'Recheck the guest limit.',
        revisedBrief: revised ? updated : undefined,
      },
      cwd,
      () => base,
    )
    assert.equal(next?.kind, 'research')
    const item = state.tickets[0]
    assert.equal(item.previous, ticket.id)
    assert.equal(item.phase, 'researching')
    assert.equal(ticket.phase, 'returned')
    assert.deepEqual(ticket.boardSnapshot, original)
    const expected = revised ? updated : original
    assert.deepEqual(item.boardSnapshot, expected)
    assert.ok(taskBrief(item).includes(JSON.stringify(expected)))
    assert.equal(item.result, undefined)
    assert.equal(item.acceptance, undefined)
    assert.equal(item.qaBrowser, undefined)
    assert.equal(item.approval, undefined)
    assert.equal(eligibleForApproval(state, item), false)
  })
}

test('manual confirmation checks every passed issue before recording any delivery', (t) => {
  const { cwd, git, state, ticket } = fixture(t)
  const second = {
    ...ticket,
    id: crypto.randomUUID(),
    title: 'Other draft',
    claim: 'Preserve edits in the other document.',
  }
  state.tickets.push(second)
  state.landing = enqueueLanding(state.landing, {
    ...state.landing.queue[0],
    id: second.id,
    title: second.title,
    patch: patch.replaceAll('change.txt', 'second.txt'),
  })
  state.landing = prepareLanding(cwd, state.landing)
  const batch = state.landing.active!
  // Simulated receipts exercise the batch policy in this temporary checkout.
  for (const platform of landingPlatforms) {
    state.landing = recordLanding(
      cwd,
      state.landing,
      {
        batchId: batch.id,
        commit: batch.commit,
        platform,
        exitCode: 0,
        command: JSON.stringify(['--', 'node', '--test']),
        durationMs: 1,
        output: '# pass 1',
      },
      true,
    )
  }
  assert.deepEqual(state.landing.passed, [ticket.id, second.id])
  git('merge', '--ff-only', batch.commit)
  const { act, hold, read } = pendingRelease(t, cwd, state)
  const release = () => act({ type: 'confirm', commit: batch.commit })
  const saved = read()
  hold('ISS-2', 'Awaiting signoff')
  assert.throws(release, /blocker on ISS-2/)
  assert.deepEqual(read(), saved)
  hold('ISS-2', null)
  release()
  assert.deepEqual(
    read().tickets.map((item) => item.phase),
    ['landed', 'landed'],
  )
})

test('a correction inherits a blocker before the next board refresh', (t) => {
  const { ticket } = fixture(t)
  const board = reconcileBoard(emptyBoard(), [ticket], [], 1)
  const held = applyBoard(
    board,
    { type: 'update', id: 'ISS-1', changes: { blocked: 'Needs review' } },
    [],
    2,
    'You',
  )
  const correction = { ...ticket, id: crypto.randomUUID(), previous: ticket.id }
  assert.equal(landingBlocker(held, [correction, ticket], [correction.id])?.id, 'ISS-1')
  const manual = applyBoard(
    emptyBoard(),
    { type: 'create', title: 'Manual work', blocked: 'Needs review' },
    [],
    1,
    'You',
  )
  assert.equal(
    landingBlocker(manual, [{ ...ticket, boardIssue: 'ISS-1' }, correction], [correction.id])?.id,
    'ISS-1',
  )
})

test('approval follows the last builder and both independent reviewers across an arbitrary correction chain', (t) => {
  const { ticket, state } = fixture(t)
  const result = ticket.result!
  result.rounds = 4
  const failed = checks(0, 2)
  failed[1].exitCode = 1
  failed[1].failedCases = ['save']
  result.evidence.push(...failed, ...checks(0, 3), ...checks(0, 4).slice(1))
  assert.equal(eligibleForApproval(state, ticket), false)
  for (const check of result.evidence) if (check.round >= 3) check.replayed = ['save']
  assert.equal(eligibleForApproval(state, ticket), true)
  result.evidence = result.evidence.filter((c) => !(c.round === 3 && c.role === 'builder'))
  assert.equal(eligibleForApproval(state, ticket), false)
})

for (const ending of ['cancel', 'failure', 'writer', 'question'])
  test('sole sign-off returns after ' + ending, async (t) => {
    const { cwd, state, ticket, git, base } = fixture(t)
    const project = 'local/' + basename(cwd)
    const storage = openStore(cwd, ':memory:')
    let writing = ending === 'writer'
    const service = productionService({
      cwd,
      storage,
      binary: 'unused',
      check() {},
      writing: () => writing,
      catalog: async () => [],
    })
    t.after(() => {
      service.close()
      storage.close()
    })
    const peer = {
      ...ticket,
      id: crypto.randomUUID(),
      phase: 'decision' as const,
      error: 'Which format?',
      result: undefined,
      skills: state.skills,
    }
    if (ending !== 'writer') state.tickets.push(peer)
    storage.saveProduction(project, state)
    const read = () => storage.readProduction(project)!
    const act = (action: unknown) =>
      service.handle({ action, project, revision: read().revision }) as ProductionState
    const current = () => act({ type: 'read' })
    assert.equal(current().tickets[0].approval, undefined)
    assert.ok(!reviewItems(current()).some((i) => i.kind === 'landing'))
    assert.throws(() => act({ type: 'prepare' }), /Lead question|workspace edits/)
    if (writing) {
      assert.equal(current().writerActive, true)
      writing = false
    } else {
      if (ending === 'question') {
        const next = act({
          type: 'answer',
          id: peer.id,
          question: peer.error,
          answer: 'Use integers.',
        })
        assert.equal(next.tickets[1].clarifications?.length, 1)
      } else {
        act({ type: 'cancel', id: peer.id })
        act({ type: 'retry', id: peer.id })
      }
      assert.equal(current().tickets[0].approval, undefined)
      assert.equal(reviewItems(current()).length, 0)
      if (ending === 'cancel') act({ type: 'cancel', id: peer.id })
      await new Promise((resolve) => setImmediate(resolve))
      assert.equal(read().tickets[1].phase, ending === 'cancel' ? 'cancelled' : 'failed')
    }
    const ready = current()
    assert.ok(ready.tickets[0].approval)
    assert.deepEqual(read().tickets[0].approval, ready.tickets[0].approval)
    assert.equal(reviewItems(ready).filter((i) => i.action === 'Ready to merge').length, 1)
    assert.equal(current().revision, ready.revision)
    writing = true
    assert.equal(current().tickets[0].approval, undefined)
    assert.throws(
      () => act({ type: 'approve', id: ticket.id, commit: ready.tickets[0].approval!.commit }),
      /workspace edits/,
    )
    writing = false
    assert.deepEqual(current().tickets[0].approval, ready.tickets[0].approval)
    assert.equal(git('rev-parse', 'HEAD'), base)
  })

test('a revised issue retires the combined tip and keeps the other reviewed patch intact', (t) => {
  const { cwd, state, ticket, base, git } = fixture(t)
  const peer = {
    ...ticket,
    id: crypto.randomUUID(),
    title: 'Other draft',
    claim: 'Preserve edits in the other document.',
  }
  ticket.boardIssue = 'ISS-1'
  ticket.boardSnapshot = { title: 'First draft', description: 'Original brief' }
  state.tickets.push(peer)
  const other = {
    ...state.landing.queue[0],
    id: peer.id,
    title: peer.title,
    patch: patch.replaceAll('change.txt', 'other.txt'),
  }
  state.landing = enqueueLanding(state.landing, other)
  state.landing = prepareLanding(cwd, state.landing)
  const batch = state.landing.active!
  for (const platform of landingPlatforms)
    state.landing = recordLanding(
      cwd,
      state.landing,
      {
        batchId: batch.id,
        commit: batch.commit,
        platform,
        exitCode: 0,
        command: JSON.stringify(['--', 'node', '--test']),
        durationMs: 1,
        output: '# pass 1',
      },
      true,
    )
  const { act, hold, read } = pendingRelease(t, cwd, state)
  hold('ISS-1', null)
  const before = read()
  const revision = {
    type: 'steer',
    id: ticket.id,
    commit: batch.commit,
    changes: 'Check the updated brief.',
    revisedBrief: { title: 'First draft', description: 'Planning notes' },
  }
  assert.throws(() => act({ type: 'confirm', commit: batch.commit }), /changed/)
  assert.throws(() => act({ ...revision, commit: base }), /no longer available/)
  assert.throws(() => act({ ...revision, revisedBrief: ticket.boardSnapshot }), /changed again/)
  assert.deepEqual(read(), before)
  act(revision)
  const after = read()
  assert.equal(after.tickets[0].previous, ticket.id)
  assert.deepEqual(after.tickets[0].boardSnapshot, revision.revisedBrief)
  assert.equal(after.tickets[1].phase, 'returned')
  assert.deepEqual(after.tickets[2], before.tickets[1])
  assert.deepEqual(after.landing.queue, [before.landing.queue[1]])
  assert.deepEqual(after.landing.history, before.landing.history)
  assert.equal(after.landing.tip, null)
  assert.deepEqual(after.landing.passed, [])
  assert.equal(git('rev-parse', 'HEAD'), base)
})

function reviewedPair(t: TestContext) {
  const setup = fixture(t)
  const { ticket, state } = setup
  ticket.crew = {
    quality: { role: 'Lead', id: 'qa', name: 'Pat', expertise: [] },
    builders: [],
    reviewers: [],
  }
  ticket.skills = { ...state.skills }
  ticket.productReviewRequired = true
  ticket.productReview = {
    mode: 'inspection',
    candidate: 0,
    summary: 'The edit persists across restarts.',
    verdict: 'passed',
  }
  ticket.acceptance = { candidate: 0, summary: 'Edits persist across restarts.', ready: true }
  const peer = structuredClone(ticket)
  peer.title = 'Preserve second document'
  peer.id = crypto.randomUUID()
  peer.claim = 'Keep the edits in a separate document.'
  peer.result!.patch = patch.replaceAll('change.txt', 'second.txt')
  peer.sharedNotes = [{ name: 'Rules', text: 'Keep draft on failure.', revision: 2, by: 'Ada' }]
  state.tickets.push(peer)
  state.landing = enqueueLanding(state.landing, {
    ...state.landing.queue[0],
    id: peer.id,
    title: peer.title,
    patch: peer.result!.patch,
  })
  return { ...setup, peer }
}
test('only the reviewed head can land, and peers re-enter the same session with the previous draft and no inherited pass', (t) => {
  const { cwd, ticket, peer, state, git, base } = reviewedPair(t)
  assert.equal(eligibleForApproval(state, peer), false)
  assert.equal(eligibleForApproval(state, ticket), true)
  peer.research = structuredClone(peer.result)
  peer.attempts = [
    { stage: 'Product review', browser: 'narrow', error: 'Saving failed on phones.' },
  ]
  for (const e of peer.result!.evidence) e.replayed = ['recover the draft']
  const paused: Ticket = {
    ...structuredClone(peer),
    id: crypto.randomUUID(),
    title: 'Separate manual pause',
    phase: 'paused',
    pauseReason: 'manual',
    pausedFrom: 'researching',
  }
  state.tickets.push(paused)
  prepareApproval(cwd, state, ticket)
  const commit = ticket.approval!.commit
  assert.deepEqual(
    reviewItems(state).filter((i) => i.kind === 'landing'),
    [],
  )
  const { act, read } = pendingRelease(t, cwd, state)
  assert.throws(() => act({ type: 'approve', id: peer.id, commit }))
  assert.equal(git('rev-parse', 'HEAD'), base)
  act({ type: 'approve', id: ticket.id, commit })
  const next = read()
  assert.equal(git('rev-parse', 'HEAD'), commit)
  assert.equal(git('ls-files', 'second.txt'), '')
  assert.equal(next.tickets[0].phase, 'landed')
  const retry = next.tickets[1]
  assert.equal(retry.id, peer.id)
  assert.equal(retry.phase, 'researching')
  assert.equal(retry.base, commit)
  assert.equal(retry.drafts?.repair?.seed, peer.result!.patch)
  assert.deepEqual(retry.drafts?.repair?.requiredCases, ['recover the draft'])
  assert.deepEqual(retry.drafts?.repair?.rechecks, [
    { summary: 'Saving failed on phones.', narrow: true },
  ])
  assert.deepEqual(retry.sharedNotes, peer.sharedNotes)
  assert.equal(retry.acceptance, undefined)
  assert.equal(retry.result, undefined)
  assert.equal(retry.productReview, undefined)
  assert.equal(retry.approval, undefined)
  assert.deepEqual(next.tickets[2], paused)
  assert.throws(() => act({ type: 'approve', id: ticket.id, commit }))
})
test('individual delivery refuses mixed queues, stale decisions and incomplete review', (t) => {
  const { ticket, peer, state } = reviewedPair(t)
  for (const alteration of [
    { conversational: undefined },
    { manualLanding: true },
    { phase: 'paused' as const },
    { productReview: undefined },
    { skills: undefined },
    { result: undefined },
    { approval: { commit: 'old', branch: 'test' } },
  ]) {
    state.tickets[1] = { ...peer, ...alteration }
    assert.equal(eligibleForApproval(state, ticket), false, JSON.stringify(Object.keys(alteration)))
  }
})
test('a blocked peer remains a saved draft after a separate approval', (t) => {
  const { cwd, ticket, peer, state } = reviewedPair(t)
  prepareApproval(cwd, state, ticket)
  const { act, hold, read } = pendingRelease(t, cwd, state)
  hold('ISS-2', 'Waiting for policy')
  act({ type: 'approve', id: ticket.id, commit: ticket.approval!.commit })
  const next = read()
  assert.equal(next.tickets[0].phase, 'landed')
  assert.equal(next.tickets[1].phase, 'failed')
  assert.equal(next.landing.returned[0].patch, peer.result!.patch)
})
