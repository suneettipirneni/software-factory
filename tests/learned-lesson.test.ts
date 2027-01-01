import test from 'node:test'
import assert from 'node:assert/strict'
import { savedLesson } from '../src/team/LearnedLesson.ts'

const lesson = {
  id: 'row',
  revision: 1,
  scope: 'project' as const,
  trigger: 'rapid repeated click',
  failure: 'selection resets twice',
  check: 'test repeated click',
  successes: 1,
  corrected: false,
  sessions: 1,
  landings: 0,
}
test('disclosure tracks the current verified receipt through corrections, reinforcement and forgetting', () => {
  const lessonByJob = { job: 'row' }
  const info = { lessonByJob, lessons: [lesson] }
  assert.equal(savedLesson(info, 'job'), lesson)
  const corrected = {
    ...lesson,
    scope: 'global' as const,
    corrected: true,
    check: 'test reverse ordering',
    successes: 2,
    sessions: 2,
  }
  assert.equal(savedLesson({ ...info, lessons: [corrected] }, 'job'), corrected)
  for (const stale of [
    undefined,
    { ...info, lessons: [] },
    { ...info, lessonByJob: {} },
    { ...info, lessons: [lesson, lesson] },
    { ...info, lessonByJob: Object.create(lessonByJob) },
  ]) {
    assert.equal(savedLesson(stale, 'job'), undefined)
  }
  assert.equal(savedLesson(info, 'another-job'), undefined)
  for (const bad of [
    { sessions: 0, landings: 1 },
    { sessions: 2 },
    { landings: -1 },
    { landings: 1.5 },
  ]) {
    assert.equal(savedLesson({ ...info, lessons: [{ ...lesson, ...bad }] }, 'job'), undefined)
  }
  for (const successes of [0, -1, 1.5, NaN])
    assert.equal(savedLesson({ ...info, lessons: [{ ...lesson, successes }] }, 'job'), undefined)
})
