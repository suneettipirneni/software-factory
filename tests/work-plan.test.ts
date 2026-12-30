import assert from 'node:assert/strict'
import test from 'node:test'
import { workPlan, type PlanStep } from '../server/codex/workPlan.ts'
import { workCoach } from '../server/codex/initiative.ts'
import { runSummary } from '../src/tasks/runSummary.ts'
import { currentWork } from '../src/tasks/activity.ts'
import type { Task } from '../src/tasks/types.ts'

test('milestones reject invalid and stale calls without replacing current progress', () => {
  const updates: PlanStep[][] = []
  const coach = workCoach('workspace-write')
  const record = workPlan((steps) => {
    updates.push(steps)
    coach.plan(steps)
  })
  const steps = ['Reproduce race', 'Fix queue', 'Verify retry']
  for (const input of [
    { steps, completed: 4 },
    { steps, completed: -1 },
    { steps, completed: 1, extra: 'bad' },
    { steps: ['a', ' a '], completed: 1 },
    { steps: [], completed: 0 },
  ]) {
    assert.equal(record('bad', input).success, false)
  }
  assert.ok(record('a', { steps, completed: 0 }).success)
  assert.ok(record('b', { steps, completed: 1 }).success)
  assert.ok(record('c', { steps, completed: 1 }).success)
  assert.ok(record('a', { steps, completed: 0 }).success)
  assert.equal(record('b', { steps, completed: 3 }).success, false)
  assert.equal(updates.length, 2)
  assert.deepEqual(
    updates[1].map((s) => s.status),
    ['completed', 'inProgress', 'pending'],
  )
  coach.observe('completed', { type: 'file_change', id: 'edit' })
  assert.ok(record('d', { steps, completed: 3 }).success)
  assert.equal(coach.gap(), 'unchecked')
  assert.ok(updates.at(-1)?.every((s) => s.status === 'completed'))
})

const task: Task = {
  id: 1,
  title: 'Queue',
  job: 'current',
  agent: 'Codex',
  source: 'Codex',
  repo: 'queue',
  stage: 'Planning',
  following: true,
  entries: [],
  branch: 'main',
  seconds: 0,
}
test('startup belongs to the active job and ends on the turn event', () => {
  assert.equal(currentWork({ ...task, startedJob: 'old' }).label, 'Starting session')
  assert.equal(currentWork({ ...task, startedJob: task.job }).label, 'Working')
  assert.equal(
    currentWork({ ...task, startedJob: 'old', entries: [{ kind: 'assistant', text: 'Reviewing' }] })
      .label,
    'Working',
  )
})
test('recap is scoped to this turn, skips unsuccessful writes and uses just the last test counts', () => {
  const summary = runSummary({
    ...task,
    base: 1,
    plan: [
      { step: 'Fix', status: 'completed' },
      { step: 'Verify', status: 'inProgress' },
    ],
    entries: [
      { kind: 'diff', text: 'previous' },
      { kind: 'tool', text: 'Run  cat > fake <<EOF\nfoo\nEOF', toolState: 'output-error' },
      {
        kind: 'tool',
        text: 'Run  cat > a <<EOF\nfoo\nEOF\ncat > b <<EOF\nbar\nEOF',
        toolState: 'output-available',
      },
      { kind: 'diff', text: 'a' },
      { kind: 'tool', text: 'Run  node --test', detail: '2 passed', toolState: 'output-available' },
      { kind: 'tool', text: 'Run  node --test', detail: '7 passed', toolState: 'output-available' },
    ],
  })
  assert.deepEqual(summary.files, ['a', 'b'])
  assert.equal(summary.checks, '7 passed')
  assert.equal(summary.completed, 1)
})
