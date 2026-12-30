import assert from 'node:assert/strict'
import test from 'node:test'
import { cycleArtifacts, turnArtifacts } from '../src/transcript/artifactSources.ts'
import type { Goal, Step } from '../shared/loops.ts'
import type { Task, Entry } from '../src/tasks/types.ts'

function entry(job: string, id: string): Entry {
  return {
    kind: 'status',
    text: 'Artifact',
    artifact: { name: 'result.png', caption: 'Result', bytes: 123, id, job, created: 123 },
  }
}
const task: Task = {
  id: 12,
  job: 'second',
  goal: 'goal',
  goalRole: 'Builder',
  goalCycle: 2,
  repo: 'app',
  source: 'Codex',
  agent: 'Codex',
  title: 'Work',
  stage: 'Done',
  branch: 'main',
  seconds: 2,
  base: 1,
  entries: [
    entry('second', 'earlier'),
    entry('first', 'wrong job'),
    entry('second', 'current'),
    entry('second', 'current'),
  ],
}
const step: Step = {
  id: 12,
  job: 'second',
  role: 'Builder',
  cycle: 2,
  commands: [],
  files: [],
  failed: 0,
  started: 10,
  prompt: 'work',
}
const goal = { id: 'goal', repo: 'app', steps: [step], cycle: 2 } as Goal

test('only the current turn contributes distinct files for the selected cycle', () => {
  assert.deepEqual(
    cycleArtifacts(goal, 2, [task]).map((x) => x.file.id),
    ['current'],
  )
  for (const cycle of [0, 1, 3, NaN]) assert.deepEqual(cycleArtifacts(goal, cycle, [task]), [])
  assert.deepEqual(turnArtifacts({ ...task, source: 'Demo' }), [])
})
test('attachment lists reject changed or ambiguous session bindings', () => {
  for (const patch of [
    { side: true },
    { repo: 'other' },
    { goal: 'other' },
    { goalCycle: 1 },
    { job: 'first' },
    { goalRole: 'Tester' },
    { id: 15 },
  ] as Partial<Task>[]) {
    assert.deepEqual(cycleArtifacts(goal, 2, [{ ...task, ...patch }]), [])
  }
  assert.deepEqual(cycleArtifacts(goal, 2, [task, { ...task, id: 22 }]), [])
  assert.deepEqual(
    cycleArtifacts({ ...goal, steps: [step, { ...step, job: 'repeat' }] }, 2, [task]),
    [],
  )
})
