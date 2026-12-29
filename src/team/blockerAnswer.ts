import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'

export function pendingBlocker(task: Task, rows: Update[]) {
  const matches = rows.flatMap((row) => {
    const note = row.reply
    if (
      note?.type !== 'note' ||
      note.state !== 'current' ||
      note.answeredBy ||
      note.update.kind !== 'blocker'
    )
      return []
    const update = note.update
    return row.task === task.id &&
      update.source === task.id &&
      update.job === task.job &&
      row.repo === task.repo &&
      update.repo === task.repo
      ? [update]
      : []
  })
  return matches.length === 1 ? matches[0] : undefined
}

// A draft aimed at one question must never follow a replacement automatically.
export type Answer = { phase: 'idle' | 'changed' } | { phase: 'answering'; id: string }
type Event =
  | { type: 'observe'; id?: string; answered?: boolean }
  | { type: 'choose'; id: string }
  | { type: 'cancel' }
export function answerTransition(value: Answer, event: Event): Answer {
  switch (event.type) {
    case 'choose':
      return { phase: 'answering', id: event.id }
    case 'cancel':
      return { phase: 'idle' }
    case 'observe':
      if (value.phase === 'answering' && event.answered) return { phase: 'idle' }
      return value.phase === 'answering' && value.id !== event.id ? { phase: 'changed' } : value
  }
}

// Only bind a visible question to the original live work in this thread.
// Mirrored messages in #general and old turns are navigation, not send targets.
export function threadQuestions(root: Update | undefined, tasks: Task[], rows: Update[]) {
  const questions = new Map<Update, Task>()
  if (!root || root.parent !== undefined || !tasks.length) return questions
  const replies = rows.filter(
    (p) =>
      p.parent === root.id &&
      p.channel === root.channel &&
      p.repo === root.repo &&
      p.reply?.type === 'note',
  )
  for (const task of tasks) {
    const question = pendingBlocker(task, replies)
    if (!question) continue
    const matches = replies.filter(
      (p) => p.reply?.type === 'note' && p.reply.update.id === question.id,
    )
    if (matches.length === 1) questions.set(matches[0], task)
  }
  return questions
}
