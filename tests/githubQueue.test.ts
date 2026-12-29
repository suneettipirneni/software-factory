import test from 'node:test'
import assert from 'node:assert/strict'
import {
  openRuns,
  runTransition,
  headFailures,
  initialQueue,
  pullQueue,
  queueTransition,
  type PullRow,
} from '../src/workspace/githubQueue.ts'
import type { WorkflowRun } from '../shared/github.ts'
const head = 'a'.repeat(40)
const run: WorkflowRun = {
  repo: 'org/web',
  run: 1,
  attempt: 2,
  name: 'test',
  head,
  headBranch: 'dev',
  status: 'completed',
  conclusion: 'failure',
}
function row(number: number): PullRow {
  return {
    item: {
      number,
      headRefOid: head,
      title: 'Fix cache',
      body: '',
      url: '',
      labels: [{ name: 'perf' }],
      updatedAt: '2026-01-01',
      author: { login: 'Lee' },
      reviewDecision: 'REVIEW_REQUIRED',
    },
    sessions: 0,
    failures: [],
    team: false,
  }
}
const a = row(1),
  b = row(11)
b.item.isDraft = true
b.item.additions = 20
b.item.deletions = 2
b.item.updatedAt = '2026-03-02'
b.team = true
a.sessions = 2
a.failures = [run]
const rows = [a, b]
test('matches only failures for the same repository and complete PR head', () => {
  const runs = [
    run,
    { ...run, repo: 'org/other' },
    { ...run, head: 'b'.repeat(40) },
    { ...run, conclusion: 'success' },
  ]
  assert.deepEqual(headFailures('org/web', a.item, runs), [run])
  assert.deepEqual(
    headFailures('org/web', { ...a.item, headRefOid: 'abc' }, [{ ...run, head: 'abc' }]),
    [],
  )
})
test('combines exact terms, presets and stable sorting without changing source order', () => {
  const visible = (filters: Partial<Pick<typeof initialQueue, 'query' | 'view' | 'sort'>>) =>
    pullQueue(rows, { ...initialQueue, ...filters }).visible
  assert.deepEqual(visible({ query: '@LEE #1 perf' }), [a])
  assert.deepEqual(visible({ query: '@le' }), [])
  for (const view of ['Needs review', 'Failed runs', 'With sessions'] as const)
    assert.deepEqual(visible({ view }), [a])
  assert.deepEqual(visible({ view: 'In Team' }), [b])
  assert.deepEqual(visible({ sort: 'Updated' }), [b, a])
  assert.deepEqual(visible({ sort: 'Smallest diff' }), [b, a])
  assert.deepEqual(visible({}), [a, b])
})
test('rejects hidden picks, restores explicit selection after filtering, resets on new snapshot', () => {
  const selected = queueTransition(initialQueue, {
    type: 'select',
    item: b.item,
    visible: [b.item],
  })
  assert.equal(
    queueTransition(selected, { type: 'select', item: a.item, visible: [b.item] }),
    selected,
  )
  const filtered = queueTransition(selected, { type: 'filter', filters: { query: '#1' } })
  assert.equal(pullQueue(rows, filtered).current, a)
  assert.equal(
    pullQueue(rows, queueTransition(filtered, { type: 'filter', filters: { query: '' } })).current,
    b,
  )
  assert.equal(queueTransition(selected, { type: 'reset' }), initialQueue)
})

test('failed run jump requires the same loaded attempt and filtering never starts a job read', () => {
  const passed = { ...run, run: 11, conclusion: 'success' }
  const runs = [passed, run]
  assert.equal(openRuns(runs, { ...run, attempt: 1 }).phase, 'browsing')
  const opened = openRuns(runs, run)
  assert.equal(opened.phase, 'inspecting')
  const browsing = runTransition(openRuns(runs), {
    type: 'filter',
    filters: { failuresOnly: true },
    runs,
  })
  assert.equal(browsing.phase, 'browsing')
  assert.equal(runTransition(browsing, { type: 'inspect', run: passed, runs }), browsing)
  assert.equal(runTransition(browsing, { type: 'inspect', run, runs }).phase, 'inspecting')
  assert.equal(
    runTransition(browsing, { type: 'filter', filters: { failuresOnly: false }, runs }).phase,
    'browsing',
  )
})
