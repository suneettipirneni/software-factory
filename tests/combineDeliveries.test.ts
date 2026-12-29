import assert from 'node:assert/strict'
import test from 'node:test'
import type { Task } from '../src/tasks/types.ts'
import {
  combineDeliveries,
  handoffMarkdown,
  handoffLimit,
} from '../src/workspace/deliverySummary.ts'

const report = { repo: 'web', title: 'Ship search', body: 'Internal brief', id: 'batch' }
function delivery(id: number, overrides: Partial<Task> = {}): Task {
  return {
    repo: report.repo,
    report: report.id,
    id,
    title: 'Package ' + id,
    outcome: 'completed',
    stage: 'Done',
    decision: 'Approved',
    agent: 'Codex',
    evidence: 'Tests passed',
    acceptance: [{ text: 'Verified', done: true }],
    entries: [{ kind: 'diff', text: 'src/search.ts', detail: 'raw patch' }],
    branch: 'main',
    seconds: 0,
    source: 'Codex',
    ...overrides,
  }
}

test('combine separates partial failures from readiness and follows reopened dependencies outside selection', () => {
  const tasks = [
    delivery(1, { stage: 'Review', decision: undefined }),
    delivery(2, { requires: [1] }),
    delivery(3, { stage: 'Queued', source: 'Local', requires: [2] }),
    delivery(4, { stage: 'Review', decision: undefined, outcome: 'failed' }),
    delivery(5),
  ]
  const result = combineDeliveries(report, tasks, new Set([3, 4, 5]))
  assert.equal(result.readiness, 'Needs attention')
  assert.equal(result.accepted, 1)
  assert.deepEqual(
    result.selected.map((row) => row.status),
    ['Blocked', 'Failed', 'Approved'],
  )
  const text = handoffMarkdown(report, result)
  assert.match(text, /Waiting for SF-1/)
  assert.match(text, /queue a replacement/)
  assert.doesNotMatch(text, /Package [12]/)
})

test('combine excludes other projects, reports, stale IDs and replaced attempts', () => {
  const scoped = [
    delivery(1, { title: 'Elsewhere', repo: 'other' }),
    delivery(2, { title: 'Private', report: 'other' }),
    delivery(3, { decision: 'Requeued', outcome: 'failed' }),
    delivery(4, { replaces: 3 }),
  ]
  const result = combineDeliveries(report, scoped)
  assert.equal(result.rows.length, 2)
  assert.deepEqual(
    result.selected.map((r) => r.task.id),
    [4],
  )
  assert.equal(result.readiness, 'All selected deliveries approved')
  assert.equal(result.overlaps.length, 0)
  assert.doesNotMatch(handoffMarkdown(report, result), /Elsewhere|Private|Package 3/)
  const stale = combineDeliveries(report, scoped, new Set([1, 2, 99]))
  assert.equal(handoffMarkdown(report, stale), '')
})

test('overlaps span all turns including approved deliveries, counting each owner once', () => {
  const one = delivery(1)
  one.entries.push({ kind: 'diff', text: './src/search.ts' }, { kind: 'diff', text: 'other.ts' })
  const result = combineDeliveries(report, [one, delivery(2)])
  assert.equal(result.overlaps.length, 1)
  assert.equal(result.overlaps[0][1].size, 2)
  assert.equal(result.readiness, 'Review shared files')
  assert.match(handoffMarkdown(report, result), /src\/search.ts · SF-1, SF-2/)
  assert.equal(combineDeliveries(report, [one]).overlaps.length, 0)
})

test('handoff excludes prompts, raw tools, stale replies and active Markdown in evidence', () => {
  const task = delivery(1, { base: 2, evidence: 'Verified\n## ![hidden](http://test) <img>' })
  task.entries.push(
    { kind: 'assistant', text: 'Previous reply' },
    { kind: 'user', text: 'Private prompt' },
    { kind: 'tool', text: 'Raw command', toolState: 'output-error', detail: 'Raw output' },
  )
  const result = combineDeliveries(report, [task])
  assert.equal(result.accepted, 0)
  const text = handoffMarkdown(report, result)
  assert.match(text, /Explain failed commands/)
  assert.doesNotMatch(text, /raw|Private|Previous|!\[|<img>|\n## !/i)
  task.entries.push({ kind: 'assistant', text: 'Current reply' })
  assert.match(handoffMarkdown(report, combineDeliveries(report, [task])), /Current reply/)
})

test('large sets are bounded with explicit omissions, including untrusted Markdown expansion', () => {
  const long = '<'.repeat(20000)
  const tasks = Array.from({ length: 100 }, (_, i) =>
    delivery(i + 1, {
      title: long,
      evidence: long,
      failureNote: long,
      entries: [
        { kind: 'assistant', text: long },
        ...Array.from({ length: 10 }, (_, j) => ({ kind: 'diff' as const, text: j + long })),
      ],
    }),
  )
  const text = handoffMarkdown(report, combineDeliveries(report, tasks))
  assert.ok(text.length <= handoffLimit)
  assert.match(text, /deliveries omitted for length/)
  assert.match(text, /2 more in Factory/)
})
