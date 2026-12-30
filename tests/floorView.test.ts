import { bubblePosition } from '../src/floor/bubblePosition.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialView, resolveView, transition, workload } from '../src/floor/floorView.ts'
import type { Task } from '../src/tasks/types.ts'

const session = (id: number, patch: Partial<Task> = {}): Task => ({
  id,
  title: 'Test',
  branch: '',
  repo: '',
  stage: 'Building',
  source: 'Codex',
  agent: 'Codex',
  seconds: 0,
  entries: [],
  ...patch,
})

test('worker focus follows phase changes and survives quiet mode', () => {
  const tasks = [session(1), session(2)]
  const focus = transition(initialView, { type: 'select', zone: 'Building', worker: 2 }, tasks)
  assert.equal(resolveView(focus, tasks).index, 1)
  const quiet = transition(focus, { type: 'toggleQuiet' }, tasks)
  const moved = [session(2, { stage: 'Testing' })]
  assert.equal(resolveView(quiet, moved).phase, 'Testing')
  assert.equal(
    resolveView(transition(quiet, { type: 'step', by: 1 }, moved), moved).phase,
    'Review',
  )
  const home = transition(quiet, { type: 'home' }, moved)
  assert.equal(home.mode, 'quiet')
  assert.deepEqual(transition(home, { type: 'toggleQuiet' }, moved), initialView)
})

test('reject stale choices and phase steps from home, allow empty stations and wrap', () => {
  assert.equal(transition(initialView, { type: 'step', by: 1 }, []), initialView)
  assert.equal(
    transition(initialView, { type: 'select', zone: 'Testing', worker: 1 }, [session(1)]),
    initialView,
  )
  const queue = transition(initialView, { type: 'select', zone: 'Queued' }, [])
  assert.equal(resolveView(queue, []).chosen, undefined)
  assert.equal(resolveView(transition(queue, { type: 'step', by: -1 }, []), []).phase, 'Friction')
})

test('separate active work, queue and actionable exceptions from snapshots and snoozed reviews', () => {
  const tasks = [
    session(1),
    session(2, { paused: true }),
    session(3, { stage: 'Queued' }),
    session(4, { stage: 'Review', snooze: 101 }),
    session(5, { source: 'Transcript' }),
    session(6, { outcome: 'failed' }),
    session(7, { stage: 'Done' }),
    session(8, { outcome: 'interrupted' }),
  ]
  const { active, queued, pending } = workload(tasks, 100)
  assert.equal(active, 1)
  assert.equal(queued, 1)
  assert.deepEqual(
    pending.map((t) => t.id),
    [2, 6, 8],
  )
  assert.equal(workload(tasks, 101).pending.length, 4)
})

test('speech avoids compact workload controls even when the scene is crowded', () => {
  for (const width of [320, 520, 930]) {
    const position = bubblePosition(width, 490, 80, 90, 156, 48, [{ x: 0, y: 0, w: width, h: 490 }])
    assert.ok(position.bottom - 48 >= 80)
  }
})

test('speech stays attached to its speaker when the near label blocks one side', () => {
  const left = bubblePosition(1320, 850, 530, 432, 198, 71, [{ x: 467, y: 312, w: 122, h: 38 }])
  assert.equal(left.left, 256)
  const right = bubblePosition(1320, 850, 790, 432, 198, 71, [{ x: 708, y: 312, w: 146, h: 38 }])
  assert.equal(right.left, 866)
})

test('dispatch selection follows the same worker to a console and ignores stale queue clicks', () => {
  const queued = [session(1, { stage: 'Queued' }), session(2)]
  const focus = transition(initialView, { type: 'select', zone: 'Queued', worker: 1 }, queued)
  assert.equal(resolveView(focus, queued).phase, 'Queued')
  const working = [session(2), session(1)]
  const { phase, chosen, index } = resolveView(focus, working)
  assert.equal(phase, 'Building')
  assert.equal(chosen?.id, 1)
  assert.equal(index, 1)
  assert.equal(transition(focus, { type: 'select', zone: 'Queued', worker: 1 }, working), focus)
  assert.deepEqual(transition(focus, { type: 'home' }, working), initialView)
})

test('a desktop Builder update clears both the dispatch bay and the station label', () => {
  const dock = { x: 285, y: 271, w: 122, h: 136 }
  const marker = { x: 463, y: 312, w: 122, h: 38 }
  const speech = bubblePosition(1320, 850, 530, 432, 198, 71, [marker, dock])
  assert.ok(speech.left > marker.x + marker.w)
  assert.ok(speech.left + 198 < 1320)
  assert.ok(speech.bottom < 432)
})
