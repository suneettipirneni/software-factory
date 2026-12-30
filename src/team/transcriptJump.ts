import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'
import { sessionReplies } from './sessionReplies.ts'

// Rebuild the journal projection at navigation time. A saved goal checkpoint
// may have a Team note even though the transcript has not arrived yet.
export type TranscriptJump = { job?: string; post: Update }
export type Destination = { phase: 'missing' } | { phase: 'found'; index: number }
export function locateReply(task: Task, { job, post }: TranscriptJump): Destination {
  const missing = { phase: 'missing' } as const
  if (!job || task.job !== job || task.id !== post.task || task.repo !== post.repo || !post.parent)
    return missing
  if (!post.reply) {
    const handoff = task.handoff
    if (
      !handoff?.discussion ||
      task.source !== 'Codex' ||
      task.side ||
      task.access !== 'read-only' ||
      task.following ||
      task.outcome !== 'completed' ||
      post.author !== task.profile ||
      handoff.channel !== post.channel ||
      post.id !== 'discussion-' + handoff.discussion + '-' + job
    )
      return missing
    const index = task.entries.findLastIndex((e) => e.kind === 'assistant')
    const answer = task.entries[index]
    if (index < (task.base ?? 0) || answer.streaming || answer.text.trim() !== post.body)
      return missing
    return { phase: 'found', index }
  }
  const row = sessionReplies(task, post.channel, post.parent, new Set()).find(
    (r) => r.id === post.id,
  )
  if (
    row?.entryIndex === undefined ||
    row.author !== post.author ||
    row.body !== post.body ||
    row.created !== post.created ||
    row.sessionResult !== post.sessionResult ||
    row.reply?.type !== post.reply.type
  )
    return missing
  const reply = post.reply
  if (
    reply.type === 'note' &&
    (row.reply.type !== 'note' || row.reply.update.job !== reply.update.job)
  )
    return missing
  // A duplicate journal ID is not a reliable scroll destination.
  let matches = 0
  for (const entry of task.entries) {
    if (reply.type === 'note' && entry.teamUpdate?.id === reply.update.id) matches++
    if (reply.type === 'steering' && entry.steeringId === reply.requestId) matches++
    if (reply.type === 'result' && entry.previousResult?.job === reply.job) matches++
  }
  if (matches > 1 || (reply.type === 'result' && reply.job === job && matches)) return missing
  return { phase: 'found', index: row.entryIndex }
}
