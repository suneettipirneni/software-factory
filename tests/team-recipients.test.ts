import assert from 'node:assert/strict'
import test from 'node:test'
import type { Task } from '../src/tasks/types.ts'
import type { Update } from '../src/team/feed.ts'
import {
  recipientTransition,
  steerTarget,
  steerTargets,
  type Recipient,
} from '../src/team/sessionReplies.ts'

const root: Update = {
  id: 'topic',
  repo: 'app',
  channel: 'review',
  author: 'You',
  created: 1,
  body: 'Check this',
}
function session(id: number, job: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    job,
    steerableJob: job,
    repo: root.repo,
    title: 'Review',
    source: 'Codex',
    agent: 'Codex',
    stage: 'Building',
    branch: 'main',
    following: true,
    entries: [],
    seconds: 0,
    ...patch,
  }
}
const a = session(1, 'A')
const b = session(2, 'B')
const c = session(3, 'C')
function row(work: Task): Update {
  return {
    ...root,
    id: 'session-' + work.id,
    parent: root.id,
    task: work.id,
    work,
    phase: 'Active',
  }
}

test('only root and immediate live work in the selected project and channel are candidates', () => {
  const open = { ...row(a), id: root.id, parent: undefined }
  const rows: Update[] = [
    open,
    row(b),
    { ...row(c), parent: row(b).id },
    { ...row(a), channel: 'other' },
    { ...row(a), repo: 'other' },
    row({ ...a, repo: 'other' }),
    { ...root, id: 'note', parent: root.id, task: a.id },
  ]
  assert.deepEqual(steerTargets(open, rows), [a, b])
  assert.equal(steerTarget(open, rows), undefined)
  assert.equal(steerTarget(open, [open]), a)
  assert.deepEqual(steerTargets(row(b), rows), [])
  assert.deepEqual(steerTargets(undefined, rows), [])
})

test('rejects all conflicting job or session owners, retaining unrelated eligible work', () => {
  for (const conflict of [
    row(a),
    row(session(4, 'A')),
    row(session(1, 'retry')),
    row(session(1, 'old', { following: false })),
    { ...row(c), task: a.id },
  ]) {
    const rows = [root, row(a), row(b), conflict]
    assert.deepEqual(steerTargets(root, rows), [b])
    assert.equal(steerTarget(root, rows), b)
  }
  assert.deepEqual(steerTargets(root, [row(a), row(session(1, 'B')), row(b)]), [])
})

test('eligibility requires a matching steerable job and an active direct session', () => {
  const patches: Partial<Task>[] = [
    { paused: true },
    { stage: 'Queued' },
    { stage: 'Done' },
    { outcome: 'failed' },
    { following: false },
    { side: true },
    { source: 'Demo' },
    { goal: 'goal' },
    { job: 'retry' },
    { steerableJob: undefined },
    { job: ' ', steerableJob: ' ' },
  ]
  for (const patch of patches) assert.deepEqual(steerTargets(root, [row({ ...a, ...patch })]), [])
  assert.deepEqual(steerTargets(root, [{ ...row(a), phase: 'Handed off' }]), [])
})

const initial: Recipient = { phase: 'initial' }
const observe = (state: Recipient, ...jobs: string[]) =>
  recipientTransition(state, { type: 'observe', jobs })
const select = (state: Recipient, job: string, ...jobs: string[]) =>
  recipientTransition(state, { type: 'select', jobs, job })

test('first sole choice is automatic and persists through reorder and unrelated completion', () => {
  assert.equal(observe(initial), initial)
  const selected = observe(initial, 'A')
  assert.deepEqual(selected, { phase: 'selected', job: 'A' })
  assert.equal(observe(selected, 'B', 'A'), selected)
  assert.equal(observe(selected, 'A'), selected)
  assert.equal(select(selected, 'A', 'A', 'B'), selected)
  assert.equal(select(selected, 'C', 'A', 'B'), selected)
  assert.deepEqual(select(selected, 'B', 'A', 'B'), { phase: 'selected', job: 'B' })
})

test('a choice stays explicit after the list shrinks or empties', () => {
  const choice = observe(initial, 'A', 'B')
  assert.deepEqual(choice, { phase: 'choose' })
  assert.equal(observe(choice, 'B'), choice)
  assert.equal(observe(choice), choice)
  assert.equal(select(choice, 'A', 'B'), choice)
  assert.equal(select(choice, 'A', 'A', 'A'), choice)
  assert.deepEqual(select(choice, 'B', 'B'), { phase: 'selected', job: 'B' })
})

test('lost recipients never silently retarget, even on reappearance', () => {
  const selected = observe(initial, 'A')
  for (const jobs of [[], ['retry'], ['A', 'A'], ['B', 'C']]) {
    const lost = observe(selected, ...jobs)
    assert.deepEqual(lost, { phase: 'lost', job: 'A' })
    assert.equal(observe(lost, 'A'), lost)
    assert.equal(observe(lost, 'B'), lost)
    assert.equal(select(lost, 'A', 'retry'), lost)
    assert.deepEqual(select(lost, 'retry', 'retry'), { phase: 'selected', job: 'retry' })
    assert.deepEqual(select(lost, 'A', 'A'), selected)
  }
})
