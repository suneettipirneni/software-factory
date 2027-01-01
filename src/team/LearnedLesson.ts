import type { Learning } from '../../shared/production/learning.ts'
// The job index is restricted to the active checkout. Do not decode a
// transcript or show a cached body after the source memory was retired.
type LearnedExperience = Pick<Learning, 'lessons' | 'lessonByJob'>

export function savedLesson(info: LearnedExperience | undefined, job: string) {
  const index = info?.lessonByJob
  if (!job || !index || !Object.hasOwn(index, job)) return
  const id = index[job]
  if (!id || typeof id !== 'string' || !Array.isArray(info?.lessons)) return
  const matches = info?.lessons?.filter((l) => l?.id === id)
  if (matches?.length !== 1) return
  const lesson = matches[0]
  if (
    !['project', 'global'].includes(lesson.scope) ||
    !Number.isSafeInteger(lesson.revision) ||
    lesson.revision < 1 ||
    !Number.isSafeInteger(lesson.successes) ||
    lesson.successes < 1 ||
    !Number.isSafeInteger(lesson.sessions) ||
    lesson.sessions < 1 ||
    !Number.isSafeInteger(lesson.landings) ||
    lesson.landings < 0 ||
    lesson.successes !== lesson.sessions + lesson.landings ||
    ![lesson.trigger, lesson.failure, lesson.check].every(
      (part) => typeof part === 'string' && part.trim(),
    )
  )
    return
  return lesson
}
