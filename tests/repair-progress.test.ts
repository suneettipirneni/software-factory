import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { branchTopicId } from '../shared/branchTopic.ts'
import type { LocalState } from '../shared/contracts.ts'
import type { Goal, GoalInput, Step } from '../shared/loops.ts'
import type { RepairReceipt } from '../shared/repairReceipt.ts'
import type { DeliveryReceipt } from '../shared/deliveryReceipt.ts'
import { approvedDeliveries, projectRepair, repairProgress } from '../shared/repairProgress.ts'

const repo = 'local/repair'
const project = 'local/source'
const topic = {
  branch: 'refs/heads/topic',
  head: 'a'.repeat(40),
  base: 'refs/heads/main',
  tip: 'b'.repeat(40),
  ancestor: 'c'.repeat(40),
  paths: ['private/path', 'other'],
}
const target = 'f'.repeat(24)
const branch = 'fix/private'
const receipt: RepairReceipt = {
  id: randomUUID(),
  phase: 'ready',
  project,
  root: branchTopicId(project, topic),
  title: 'private original',
  branch,
  head: topic.head,
  target,
  digest: 'd'.repeat(64),
  updated: 2,
}
const input: GoalInput = {
  repo,
  title: 'private edited',
  instructions: 'private prompt',
  checks: ['private check', 'other check'],
  write: true,
  reviewBuilders: true,
  budget: 2,
  repair: {
    target,
    branch,
    topic,
    replies: [{ id: 'private message', author: 'Ada', body: 'private quote', created: 1 }],
  },
}
const step: Step = {
  id: 42,
  role: 'Reviewer',
  cycle: 1,
  job: randomUUID(),
  started: 1,
  prompt: 'private prompt',
  commands: ['private output'],
  files: topic.paths,
  failed: 0,
}
const final = { ...step, outcome: 'completed', summary: 'private report' }
const goal: Goal = {
  ...input,
  id: randomUUID(),
  requestId: receipt.id,
  status: 'review',
  steps: [final],
  next: 'Reviewer',
  cycle: 1,
  started: 1,
  note: 'private note',
  feedback: [],
}
const row: LocalState['tasks'][number] = {
  id: final.id,
  job: final.job,
  goal: goal.id,
  repo,
  branch,
  source: 'Codex',
  agent: 'Codex',
  profileRole: 'Reviewer',
  title: 'private title',
  stage: 'Done',
  outcome: 'completed',
  seconds: 4,
  following: false,
  entries: [{ kind: 'tool', text: 'private output' }],
  comments: [{ resolved: true, body: 'private thread' }],
  decision: 'Approved',
  acceptance: goal.checks.map((text) => ({ text, done: true })),
  evidence: 'https://private.example',
  repairProof: { revision: '1'.repeat(64), selected: ['2'.repeat(64)], acknowledged: true },
}
const empty = { goals: [], tasks: [] }
const journal = { goals: [goal], tasks: [row] }
const unavailable = { phase: 'unavailable' }
const snapshot = { phase: 'review', role: 'Reviewer', cycle: 1, turns: 7, completed: 1, checks: 2 }

test('only the pinned source and matching destination draft can be projected before launch', () => {
  const draft = { project: repo, input }
  const pending = { ...empty, draft }
  assert.deepEqual(projectRepair(receipt, repo, topic, pending), { phase: 'draft', checks: 2 })
  assert.deepEqual(
    projectRepair(receipt, repo, topic, { ...empty, draft: { project: repo, input: null } }),
    { phase: 'discarded' },
  )
  assert.deepEqual(projectRepair(receipt, repo, topic, empty), unavailable)
  assert.deepEqual(projectRepair(receipt, repo, topic, { ...journal, draft }), unavailable)
  assert.deepEqual(
    projectRepair(receipt, repo, topic, { ...pending, draft: { project, input: null } }),
    unavailable,
  )
  assert.deepEqual(
    projectRepair({ ...receipt, phase: 'created' }, repo, topic, pending),
    unavailable,
  )
  for (const change of [
    { project: 'another' },
    { root: 'different' },
    { head: 'd'.repeat(40) },
    { target: '0'.repeat(24) },
    { branch: 'other' },
  ]) {
    assert.deepEqual(projectRepair({ ...receipt, ...change }, repo, topic, pending), unavailable)
    assert.deepEqual(projectRepair({ ...receipt, ...change }, repo, topic, journal), unavailable)
  }
  for (const change of [
    { repo: project },
    { repair: undefined },
    { repair: { ...input.repair!, topic: { ...topic, paths: [] } } },
    { repair: { ...input.repair!, topic: { ...topic, ancestor: topic.tip } } },
  ]) {
    assert.deepEqual(
      projectRepair(receipt, repo, topic, {
        ...empty,
        draft: { project: repo, input: { ...input, ...change } },
      }),
      unavailable,
    )
    assert.deepEqual(
      projectRepair(receipt, repo, topic, { ...journal, goals: [{ ...goal, ...change }] }),
      unavailable,
    )
  }
})

test('delivery phase follows reserved turns, paused and interrupted steps, retries and terminal outcomes', () => {
  const project = (changes: Partial<Goal>) =>
    projectRepair(receipt, repo, topic, { tasks: [], goals: [{ ...goal, ...changes }] })
  const active = { ...step, role: 'Builder' as const }
  const proposal = {
    id: 'p',
    created: 0,
    prompt: 'private',
    cycle: 1,
    slot: 1,
    agent: 'private agent',
    access: 'workspace-write' as const,
    effort: 'medium' as const,
  }
  assert.deepEqual(project({ status: 'running', steps: [], next: 'Lead' }), {
    phase: 'ready',
    role: 'Lead',
    cycle: 1,
    turns: 7,
    completed: 0,
    checks: 2,
  })
  assert.equal(
    project({ status: 'paused', steps: [], next: 'Builder', proposal, slot: 1 }).phase,
    'approval',
  )
  for (const [status, phase] of [
    ['running', 'working'],
    ['paused', 'pausing'],
    ['blocked', 'recovering'],
  ] as const) {
    const result = project({ status, steps: [active], next: 'Builder' })
    assert.equal(result.phase, phase)
    assert.equal(result.role, 'Builder')
    assert.equal(result.completed, 0)
  }
  for (const status of ['blocked', 'paused', 'stopped'] as const)
    assert.equal(project({ status }).phase, status)
  assert.equal(
    project({
      status: 'exhausted',
      cycle: 2,
      steps: [{ ...final, cycle: 2, verification: { state: 'failed', reason: 'private' } }],
    }).phase,
    'exhausted',
  )
  assert.deepEqual(project({}), snapshot)
  assert.equal(
    project({ status: 'running', steps: [{ ...final, id: 1, job: 'old' }, step] }).completed,
    0,
  )
})

test('only the final Reviewer contributes exact verified checks and unresolved threads', () => {
  const earlier = { ...row, id: 1, job: 'previous' }
  const earlierStep = { ...final, id: earlier.id, job: earlier.job, role: 'Tester' as const }
  const pending = {
    ...row,
    decision: undefined,
    stage: 'Review' as const,
    acceptance: [
      { text: 'private check', done: true },
      { text: 'private check', done: true },
      { text: 'other check', done: false },
      { text: 'unrelated', done: true },
    ],
    comments: [{ resolved: false }, { resolved: true }, { resolved: false }],
  }
  const view = projectRepair(receipt, repo, topic, {
    goals: [{ ...goal, steps: [earlierStep, final] }],
    tasks: [earlier, pending],
  })
  assert.deepEqual(view, { ...snapshot, completed: 2, verified: 1, unresolved: 2 })
  assert.deepEqual(
    projectRepair(receipt, repo, topic, { goals: [goal], tasks: [earlier] }),
    snapshot,
  )
})

test('approved is a historical receipt only, and reopening clears proof details', () => {
  const result = projectRepair(receipt, repo, topic, journal)
  assert.deepEqual(result, {
    ...snapshot,
    phase: 'approved',
    verified: 2,
    unresolved: 0,
    revision: '1'.repeat(64),
    included: 1,
    acknowledged: true,
  })
  assert.deepEqual(repairProgress.parse(result), result)
  assert.doesNotMatch(JSON.stringify(result), /private|https:|Ada|22222222/)
  const reopened = { ...row, decision: undefined, stage: 'Review' as const }
  assert.deepEqual(projectRepair(receipt, repo, topic, { goals: [goal], tasks: [reopened] }), {
    ...snapshot,
    verified: 2,
    unresolved: 0,
  })
  for (const extra of [
    { path: 'private' },
    { entries: [] },
    { phase: 'finished' },
    { role: 'private' },
    { checks: -1 },
    { revision: 'short' },
    { included: 11 },
  ]) {
    assert.equal(repairProgress.safeParse({ ...result, ...extra }).success, false)
  }
})

test('ambiguous IDs, incorrect ownership, malformed proofs and invalid approvals fail closed', () => {
  const other = { ...goal, id: randomUUID(), requestId: randomUUID() }
  for (const goals of [
    [goal, { ...other, requestId: goal.requestId }],
    [goal, other],
    [other],
    [{ ...goal, steps: [] }],
    [{ ...goal, steps: [step] }],
    [{ ...goal, steps: [{ ...final, failed: 1 }] }],
    [{ ...goal, steps: [{ ...final, cycle: 2 }] }],
  ]) {
    assert.deepEqual(projectRepair(receipt, repo, topic, { ...journal, goals }), unavailable)
  }
  assert.deepEqual(
    projectRepair(receipt, repo, topic, { goals: [goal], tasks: [row, row] }),
    unavailable,
  )
  for (const change of [
    { job: 'other' },
    { id: 17 },
    { repo: project },
    { goal: 'other' },
    { side: true },
    { profileRole: 'Tester' as const },
    { goalRole: 'Lead' },
    { goalCycle: 2 },
    { source: 'Demo' as const },
    { repairProof: undefined },
    { repairProof: { ...row.repairProof!, revision: 'short' } },
    { evidence: '' },
    { acceptance: [] },
    { comments: [{ resolved: false }] },
    { following: true },
  ]) {
    assert.deepEqual(
      projectRepair(receipt, repo, topic, { goals: [goal], tasks: [{ ...row, ...change }] }),
      unavailable,
    )
  }
})

test('origin-aware repair drafts reject relinked requests, threads and self references', () => {
  const origin = { workspace: 'root', root: receipt.root, id: receipt.id }
  function project(change: Partial<typeof origin>) {
    return projectRepair(receipt, repo, topic, {
      ...empty,
      draft: {
        project: repo,
        input: {
          ...input,
          repair: { ...input.repair!, origin: { ...origin, ...change } },
        },
      },
    })
  }
  assert.equal(project({}).phase, 'draft')
  for (const change of [
    { id: randomUUID() },
    { root: 'branch-' + 'a'.repeat(32) },
    { workspace: target },
  ])
    assert.deepEqual(project(change), unavailable)
})

const origin = { workspace: 'e'.repeat(24), root: receipt.root, id: receipt.id }
const linkedGoal = { ...goal, repair: { ...goal.repair!, origin } }
function delivery(updated: number, phase: DeliveryReceipt['phase'] = 'staged'): DeliveryReceipt {
  const base = {
    updated,
    attempt: randomUUID(),
    goal: goal.id,
    source: target,
    head: topic.head,
    revision: row.repairProof!.revision,
    expected: '3'.repeat(64),
    branch: 'deliver/private-' + updated,
    count: 1,
  }
  return phase === 'creating' || phase === 'failed'
    ? { ...base, phase }
    : { ...base, phase, target: '4'.repeat(24) }
}
function history(deliveries: DeliveryReceipt[]) {
  return { goals: [linkedGoal], tasks: [row], deliveries }
}

test('approval discloses aggregate counts only and every non-staged phase needs attention', () => {
  const rows = [
    delivery(5),
    delivery(4, 'failed'),
    delivery(3, 'creating'),
    delivery(2, 'created'),
    delivery(1, 'incomplete'),
  ]
  const saved = history(rows)
  const progress = projectRepair(receipt, repo, topic, saved)
  const counts = { staged: 1, attention: 4, more: false }
  assert.deepEqual(progress, {
    ...projectRepair(receipt, repo, topic, journal),
    deliveries: counts,
  })
  assert.deepEqual(repairProgress.parse(progress), progress)
  assert.deepEqual(approvedDeliveries(receipt, repo, topic, saved), rows)
  for (const extra of [
    { phase: 'review' },
    { revision: undefined },
    { deliveries: { ...counts, expected: rows[0].expected } },
    { deliveries: { ...counts, staged: 0, attention: 0 } },
    { deliveries: { ...counts, staged: -1 } },
    { deliveries: { ...counts, attention: 50 } },
    { deliveries: { ...counts, more: true } },
  ])
    assert.equal(repairProgress.safeParse({ ...progress, ...extra }).success, false)
})

test('overflow proves more history without counting the 51st attempt', () => {
  const rows = Array.from({ length: 51 }, (_, i) =>
    delivery(51 - i, i === 50 ? 'failed' : 'staged'),
  )
  for (const n of [50, 51]) {
    const saved = history(rows.slice(0, n))
    const progress = projectRepair(receipt, repo, topic, saved)
    assert.deepEqual(progress.deliveries, { staged: 50, attention: 0, more: n === 51 })
    assert.ok(repairProgress.safeParse(progress).success)
    assert.deepEqual(approvedDeliveries(receipt, repo, topic, saved), saved.deliveries)
  }
})

test('invalid, stale or unordered history hides the entire window without changing approval', () => {
  const first = delivery(100)
  const tail = delivery(90)
  const overflow = Array.from({ length: 51 }, (_, i) => delivery(80 - i))
  for (const rows of [
    [],
    [first, ...overflow],
    [first, ...overflow.slice(0, 49), { ...tail, updated: 1, revision: '9'.repeat(64) }],
    ...[
      { goal: randomUUID() },
      { source: origin.workspace },
      { target: origin.workspace },
      { target },
      { revision: '9'.repeat(64) },
      { head: '8'.repeat(40) },
      { attempt: first.attempt.toUpperCase() },
      { attempt: first.attempt },
      { updated: 100 },
      { updated: 101 },
      { expected: 'invalid' },
      { count: 0 },
      { private: 'note' },
    ].map((change) => [first, { ...tail, ...change }]),
  ]) {
    const saved = history(rows)
    assert.deepEqual(
      projectRepair(receipt, repo, topic, saved),
      projectRepair(receipt, repo, topic, journal),
    )
    assert.deepEqual(approvedDeliveries(receipt, repo, topic, saved), [])
  }
})

test('legacy, relinked, reopened, ambiguous and superseded approvals never disclose attempts', () => {
  const saved = history([delivery(1)])
  for (const context of [
    { ...saved, goals: [goal] },
    { ...saved, goals: [linkedGoal, linkedGoal] },
    ...[{ id: randomUUID() }, { root: 'branch-' + 'b'.repeat(32) }, { workspace: target }].map(
      (change) => ({
        ...saved,
        goals: [
          { ...linkedGoal, repair: { ...linkedGoal.repair, origin: { ...origin, ...change } } },
        ],
      }),
    ),
    { ...saved, tasks: [{ ...row, decision: undefined }] },
    {
      ...saved,
      tasks: [{ ...row, repairProof: { ...row.repairProof!, revision: '5'.repeat(64) } }],
    },
    { ...saved, tasks: [{ ...row, evidence: '' }] },
  ]) {
    assert.equal(projectRepair(receipt, repo, topic, context).deliveries, undefined)
    assert.deepEqual(approvedDeliveries(receipt, repo, topic, context), [])
  }
  assert.deepEqual(approvedDeliveries(receipt, project, topic, saved), [])
  assert.deepEqual(approvedDeliveries(receipt, repo, { ...topic, paths: [] }, saved), [])
})
