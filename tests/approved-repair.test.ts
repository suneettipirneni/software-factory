import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { approvedRepair } from '../server/approvedRepair.ts'
import type { Goal, Step } from '../shared/loops.ts'
import type { LocalState } from '../shared/contracts.ts'

type Storage = Parameters<typeof approvedRepair>[0]
const project = 'local/fix'
const scope = 'a'.repeat(24)
const revision = 'b'.repeat(64)
function fixture() {
  const id = randomUUID()
  const requestId = randomUUID()
  const job = randomUUID()
  const final: Step = {
    role: 'Reviewer',
    job,
    id: 42,
    cycle: 1,
    started: 1,
    prompt: 'Review',
    commands: [],
    files: [],
    outcome: 'completed',
    failed: 0,
  }
  const goal: Goal = {
    id,
    requestId,
    repo: project,
    title: 'Repair',
    instructions: 'Fix',
    checks: ['Test', 'Build'],
    write: true,
    reviewBuilders: true,
    budget: 2,
    cycle: 1,
    started: 1,
    status: 'review',
    next: 'Reviewer',
    steps: [final],
    note: '',
    feedback: [],
    repair: {
      target: scope,
      branch: 'fix/login',
      topic: {
        branch: 'refs/heads/topic',
        base: 'refs/heads/main',
        head: 'a'.repeat(40),
        tip: 'b'.repeat(40),
        ancestor: 'c'.repeat(40),
        paths: [],
      },
      replies: [],
      origin: { workspace: 'root', id: requestId, root: 'branch-' + 'a'.repeat(32) },
    },
  }
  const row: LocalState['tasks'][number] = {
    id: 42,
    job,
    goal: id,
    repo: project,
    branch: project,
    title: 'Review',
    source: 'Codex',
    agent: 'Codex',
    stage: 'Done',
    outcome: 'completed',
    seconds: 1,
    entries: [],
    decision: 'Approved',
    acceptance: goal.checks.map((text) => ({ text, done: true })),
    evidence: 'Verified',
    repairProof: { revision, selected: ['d'.repeat(64)], acknowledged: true },
  }
  const saved: NonNullable<ReturnType<Storage['find']>> = {
    id: job,
    access: 'read-only',
    started: 1,
    thread: null,
    outcome: 'completed',
    owner: { kind: 'goal', goal: id, repo: project, id: 42 },
  }
  const events = [JSON.stringify({ type: 'turn.completed' })]
  const goals = [goal]
  const journal: ReturnType<Storage['repairJournal']> = { goals: [goal], tasks: [row] }
  const storage: Storage = {
    goals: () => structuredClone(goals),
    repairJournal: (key) => {
      assert.equal(key, requestId)
      return structuredClone(journal)
    },
    find: (key) => (key === job ? saved : undefined),
    events: (key) => (key === job ? events : []),
  }
  const read = () => approvedRepair(storage, project, scope, id, revision)
  return { storage, read, goals, goal, journal, row, saved, events, final, id, job, requestId }
}

test('reads fresh approval and returns only the bound repair, proof and job identifiers', () => {
  const { read, goal, row, job, requestId } = fixture()
  const result = read()
  assert.deepEqual(result, { repair: goal.repair, proof: row.repairProof, job, requestId })
  row.decision = 'Changes requested'
  assert.throws(read)
  row.decision = 'Approved'
  assert.deepEqual(read(), result)
  row.repairProof!.revision = 'c'.repeat(64)
  assert.throws(read)
  assert.equal(result.proof.revision, revision)
})

test('checkout, request, origin and both checkpoint reads must agree', () => {
  const { storage, id, goal, read, journal } = fixture()
  assert.throws(() => approvedRepair(storage, 'local/other', scope, id, revision))
  assert.throws(() => approvedRepair(storage, project, 'c'.repeat(24), id, revision))
  assert.throws(() => approvedRepair(storage, project, scope, randomUUID(), revision))
  journal.goals = [{ ...goal, status: 'stopped' }]
  assert.throws(read)
  journal.goals = [goal]
  goal.repair!.origin!.workspace = scope
  assert.throws(read)
  goal.repair!.origin!.workspace = 'root'
  goal.repair!.origin!.id = randomUUID()
  assert.throws(read)
  delete goal.repair!.origin
  assert.ok(read())
  delete goal.requestId
  assert.throws(read)
})

test('ambiguous reviewer ownership, duplicate requests and pending drafts block delivery', () => {
  for (const collision of ['id', 'request', 'step', 'job', 'row', 'draft', 'journal']) {
    const { goals, goal, journal, row, read, final } = fixture()
    const other = { ...goal, id: randomUUID(), requestId: randomUUID(), steps: [] as Step[] }
    switch (collision) {
      case 'id':
        goals.push({ ...other, id: goal.id })
        break
      case 'request':
        goals.push({ ...other, requestId: goal.requestId })
        break
      case 'step':
        goals.push({ ...other, steps: [{ ...final, job: randomUUID() }] })
        break
      case 'job':
        goals.push({ ...other, steps: [{ ...final, id: 777 }] })
        break
      case 'row':
        journal.tasks.push({ ...row, id: 777 })
        break
      case 'draft':
        journal.draft = { project, input: null }
        break
      case 'journal':
        journal.goals.push(goal)
        break
    }
    assert.throws(read, collision)
  }
})

test('only the completed final Reviewer in the active review cycle qualifies', () => {
  for (const change of [
    { role: 'Tester' },
    { cycle: 2 },
    { failed: 1 },
    { outcome: 'failed' },
    { verification: { state: 'failed', reason: 'errors' } },
  ]) {
    const { final, read } = fixture()
    Object.assign(final, change)
    assert.throws(read, JSON.stringify(change))
  }
  for (const change of [
    { status: 'exhausted' },
    { next: 'Builder' },
    { steps: [] },
    { repair: undefined },
  ]) {
    const { goal, read } = fixture()
    Object.assign(goal, change)
    assert.throws(read, JSON.stringify(change))
  }
})

test('rejects mismatched task, incomplete checks, reopened threads, prerequisites or malformed proof', () => {
  for (const change of [
    { id: 17 },
    { job: randomUUID() },
    { goal: randomUUID() },
    { repo: 'local/elsewhere' },
    { goalCycle: 2 },
    { profileRole: 'Tester' },
    { goalRole: 'Lead' },
    { source: 'Demo' },
    { stage: 'Review' },
    { following: true },
    { requires: [1] },
    { evidence: ' ' },
    { acceptance: [{ text: 'Test', done: true }] },
    {
      acceptance: [
        { text: 'Test', done: true },
        { text: 'Build', done: false },
      ],
    },
    { comments: [{ body: 'Reopened', resolved: false }] },
    { comments: [{ body: 'Discussion', resolved: true, replyDraft: 'pending' }] },
    { repairProof: undefined },
    { repairProof: { revision, selected: [revision, revision], acknowledged: true } },
  ]) {
    const { row, read } = fixture()
    Object.assign(row, change)
    assert.throws(read, JSON.stringify(change))
  }
})

test('revalidates durable job ownership, terminal event and failed command explanation', () => {
  const { saved, events, read, row } = fixture()
  assert.ok(read())
  saved.owner!.supersededBy = randomUUID()
  assert.throws(read)
  delete saved.owner!.supersededBy
  saved.outcome = 'running'
  assert.throws(read)
  saved.outcome = 'completed'
  events.unshift(
    JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', exit_code: 1 } }),
  )
  assert.throws(read, /failed commands/)
  row.failureNote = 'Expected negative test'
  assert.ok(read())
  events.pop()
  assert.throws(read, /completed job journal/)
})

test('missing, unowned or wrongly attributed Codex jobs cannot authorize delivery', () => {
  for (const mismatch of ['missing', 'owner', 'repo', 'goal', 'session', 'verification']) {
    const { read, saved, storage, final } = fixture()
    switch (mismatch) {
      case 'missing':
        storage.find = () => undefined
        break
      case 'owner':
        saved.owner = null
        break
      case 'repo':
        saved.owner!.repo = 'local/elsewhere'
        break
      case 'goal':
        saved.owner = { kind: 'goal', id: 42, repo: project, goal: randomUUID() }
        break
      case 'session':
        saved.owner!.id = 99
        break
      case 'verification':
        Object.assign(final, { verification: { state: 'invalid' } })
        break
    }
    assert.throws(read, mismatch)
  }
})
