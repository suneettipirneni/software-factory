import { compare, comparePaths } from '../src/tasks/sessionComparison.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  transition,
  groupRows,
  queueSignal,
  canSnooze,
  readDisplay,
  defaults,
} from '../src/tasks/sessionQueue.ts'
import type { Task } from '../src/tasks/types.ts'

const task: Task = {
  id: 1,
  repo: 'a',
  title: 'One',
  branch: 'main',
  stage: 'Queued',
  source: 'Local',
  agent: 'Codex',
  seconds: 0,
  entries: [],
  report: 'r',
}

test('check transitive approvals, never claim missing history is a confirmed blocker', () => {
  const child = { ...task, requires: [2] }
  const parent: Task = {
    ...task,
    id: 2,
    source: 'Codex',
    stage: 'Done',
    decision: 'Approved',
    outcome: 'completed',
    acceptance: [{ text: 'checked', done: true }],
    evidence: 'passed',
    requires: [-3],
  }
  assert.equal(queueSignal(child, [task], false)?.kind, 'Unknown')
  assert.equal(queueSignal(child, [parent], true)?.text, 'Waiting for SF-S3')
  assert.equal(queueSignal(child, [{ ...parent, repo: 'b' }], true)?.kind, 'Blocked')
  assert.equal(
    queueSignal(child, [parent, { ...parent, id: -3, requires: [] }], true)?.kind,
    'Ready',
  )
  assert.equal(
    queueSignal(
      {
        ...task,
        stage: 'Testing',
        following: true,
        entries: [{ kind: 'status', text: '', reconnecting: true }],
      },
      [],
      true,
    )?.text,
    'Reconnecting…',
  )
})
test('shift toggles follow display order and lose their anchor when hidden', () => {
  const order = [3, 1, 4, -2]
  const start = transition({ ids: [] }, order, { type: 'toggle', id: 1, range: false })
  const range = transition(start, order, { type: 'toggle', id: -2, range: true })
  assert.deepEqual(range.ids, [1, 4, -2])
  assert.deepEqual(transition(range, order, { type: 'toggle', id: 4, range: true }).ids, [-2])
  const scoped = transition(range, [3, 4], { type: 'reconcile' })
  assert.deepEqual(scoped, { ids: [4], anchor: undefined })
  assert.deepEqual(transition(scoped, order, { type: 'toggle', id: 99, range: true }), scoped)
  assert.deepEqual(
    transition(scoped, [3, 4], { type: 'batch', ids: [3, 99], checked: true }).ids,
    [4, 3],
  )
  assert.deepEqual(transition(scoped, order, { type: 'clear' }).ids, [])
})
test('group order follows first sorted result and preserves order within groups', () => {
  const rows = [task, { ...task, id: 2, repo: 'b' }, { ...task, id: 3 }]
  assert.deepEqual(
    groupRows(rows, 'Project', () => '').flatMap(([, items]) => items.map((t) => t.id)),
    [1, 3, 2],
  )
  assert.equal(groupRows(rows, 'None', () => '').length, 1)
  assert.deepEqual(readDisplay('broken'), defaults)
  assert.deepEqual(readDisplay('{"hidden":["Status","Changes"],"group":"Bad","compact":true}'), {
    ...defaults,
    hidden: ['Changes'],
    compact: true,
  })
})
test('bulk snooze rejects mixed, live and already deferred selections', () => {
  const review: Task = { ...task, stage: 'Review' }
  assert.ok(canSnooze([review]))
  for (const row of [
    task,
    { ...review, following: true },
    { ...review, snooze: Date.now() + 60000 },
  ])
    assert.ok(!canSnooze([review, row]))
  assert.ok(!canSnooze([]))
})

test('comparison rejects stale events after close and resets filters on tab changes', () => {
  const closed = compare({ tab: 'Results' }, { type: 'close' })
  assert.equal(compare(closed, { type: 'tab', value: 'Files' }), closed)
  const results = compare(closed, { type: 'open' })
  assert.equal(compare(results, { type: 'focus' }), results)
  const files = compare(results, { type: 'tab', value: 'Files' })
  assert.deepEqual(compare(files, { type: 'focus' }), { tab: 'Files', query: '', focused: true })
  const search = compare(files, { type: 'search', query: 'abc' })
  assert.deepEqual(compare(search, { type: 'tab', value: 'Steps' }), {
    tab: 'Steps',
    query: '',
    focused: false,
  })
  assert.equal(compare(search, { type: 'tab', value: 'invalid' }), search)
})

test('align unique shared paths only within one project', () => {
  const paths = (...names: string[]) => names.map((text) => ({ kind: 'diff' as const, text }))
  const a = { ...task, entries: paths('a', 'z', 'y', 'y') }
  const b = { ...task, id: 2, entries: paths('y', 'b', 'z') }
  assert.deepEqual(comparePaths([a, b]).files, [
    ['z', 'y', 'a'],
    ['z', 'y', 'b'],
  ])
  assert.equal(comparePaths([a, { ...b, repo: 'other' }]).shared.size, 0)
})
