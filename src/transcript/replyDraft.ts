import type { PatchNote, Task } from '../tasks/types.ts'

import { replyLimit } from '../../shared/review.ts'
export { replyLimit }
export type ThreadAction =
  | { type: 'edit'; body: string }
  | { type: 'post'; id: string; created: number }
  | { type: 'discard' | 'resolve' | 'reopen' }

export function threadState(task: Task, note: PatchNote) {
  if (task.stage === 'Done' || task.following || task.source === 'Transcript') return 'locked'
  if (note.resolved) return 'resolved'
  return note.replyDraft?.trim() ? 'draft' : 'open'
}

// The note object is the revision shown to the reviewer. A delayed post or
// discard must never clear a newer revision or a different patch's reply.
export function changeThread(
  task: Task,
  note: PatchNote,
  event: ThreadAction,
): Partial<Task> | undefined {
  if (!task.comments?.includes(note)) return
  const state = threadState(task, note)
  if (state === 'locked') return
  const patch = (data: Partial<PatchNote>, published = false): Partial<Task> => ({
    comments: task.comments?.map((c) => (c === note ? { ...c, ...data } : c)),
    ...(published ? { decision: undefined } : {}),
  })
  switch (event.type) {
    case 'edit':
      if (state === 'resolved' || event.body.length > replyLimit) return
      return patch({ replyDraft: event.body || undefined })
    case 'discard':
      if (!note.replyDraft) return
      return patch({ replyDraft: undefined })
    case 'resolve':
      if (state !== 'open') return
      return patch({ resolved: true, replyDraft: undefined }, true)
    case 'reopen':
      if (state !== 'resolved') return
      return patch({ resolved: false }, true)
    case 'post': {
      const body = note.replyDraft?.trim()
      if (
        state !== 'draft' ||
        !body ||
        body.length > replyLimit ||
        note.replies?.some((r) => r.id === event.id)
      )
        return
      return patch(
        {
          replyDraft: undefined,
          replies: [...(note.replies ?? []), { id: event.id, created: event.created, body }],
        },
        true,
      )
    }
  }
}
