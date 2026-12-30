import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import { threadProgress } from '../src/team/threadProgress.ts'

const builder = { id: 1, job: 'root', role: 'Builder', cycle: 1, slot: 1 } as Step
const goal = {
  repo: 'web',
  id: 'g',
  budget: 2,
  status: 'running',
  steps: [builder],
  cycle: 1,
  checks: ['Works'],
} as Goal
const task = {
  id: 1,
  job: 'root',
  goal: 'g',
  repo: 'web',
  goalRole: 'Builder',
  goalCycle: 1,
  source: 'Codex',
  plan: [{ step: 'Reproduce', status: 'in_progress' }],
} as Task
const project = (g: Goal, tasks = [task]) => threadProgress([g], 'web', 'root', tasks)

test('only a unique project thread and matching session can expose a live plan', () => {
  assert.equal(project(goal)?.milestones, task.plan)
  assert.equal(project({ ...goal, repo: 'other' }), undefined)
  assert.equal(threadProgress([goal, goal], 'web', 'root', [task]), undefined)
  for (const tasks of [[task, task], [{ ...task, id: 2 }], [{ ...task, repo: 'other' }]]) {
    assert.equal(project(goal, tasks)?.assignments[0].task, undefined)
    assert.equal(project(goal, tasks)?.milestones, undefined)
  }
  const done = {
    ...builder,
    outcome: 'completed' as const,
    milestones: [{ step: 'Fixed', status: 'completed' }],
  }
  assert.equal(project({ ...goal, steps: [done] })?.milestones, done.milestones)
  assert.equal(project({ ...goal, steps: [done], cycle: 2 })?.milestones, undefined)
})
test('held, cancelled, superseded and previous-cycle reviews never show approval', () => {
  const reviewer = {
    ...builder,
    role: 'Reviewer',
    outcome: 'completed',
    criteria: [{ state: 'pass', evidence: 'test passed' }],
  } as Step
  const done: Goal = { ...goal, status: 'review', steps: [reviewer] }
  const show = (g: Goal) => project(g, [{ ...task, goalRole: 'Reviewer', decision: 'Approved' }])
  assert.equal(show(done)?.decision, 'Approved')
  for (const stale of [
    { cycle: 2 },
    { outputGuard: { phase: 'held' } },
    { verificationRetry: { cycle: 1, job: 'root' } },
    { steps: [{ ...reviewer, cancellation: 'cancelled' }] },
    { steps: [{ ...reviewer, criteria: [] }] },
  ]) {
    const data = show({ ...done, ...stale } as Goal)
    assert.equal(data?.report, undefined)
    assert.equal(data?.decision, undefined)
  }
})
