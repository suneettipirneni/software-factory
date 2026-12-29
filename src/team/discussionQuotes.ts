import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'
import { response } from './discussion.ts'

// Task numbers can be reused across projects or retained after a resume.
// Attribute a reply only while both journal entries still match their jobs.
export function discussionQuotes(repo: string, posts: Update[], tasks: Task[]) {
  const byId = new Map<string, Update | null>()
  const sessions = new Map<number, Task | null>()
  const jobs = new Set<string>()
  const duplicateJobs = new Set<string>()
  for (const p of posts) if (p.repo === repo) byId.set(p.id, byId.has(p.id) ? null : p)
  for (const t of tasks) {
    if (t.repo !== repo) continue
    sessions.set(t.id, sessions.has(t.id) ? null : t)
    if (t.job) {
      if (jobs.has(t.job)) duplicateJobs.add(t.job)
      jobs.add(t.job)
    }
  }
  function reply(t: Task, root: Update) {
    const h = t.handoff
    if (
      !t.job ||
      duplicateJobs.has(t.job) ||
      t.source !== 'Codex' ||
      t.access !== 'read-only' ||
      t.side ||
      t.following ||
      t.outcome !== 'completed' ||
      !h?.attempt ||
      h.discussion !== root.id ||
      h.channel !== root.channel ||
      h.topic !== root.body
    )
      return
    const post = byId.get('discussion-' + root.id + '-' + t.job)
    if (
      post &&
      post.task === t.id &&
      post.parent === (root.parent ?? root.id) &&
      post.channel === root.channel &&
      post.author === t.profile &&
      post.body === response(t)
    )
      return post
  }
  const quotes = new Map<Update, Update>()
  for (const task of sessions.values()) {
    const h = task?.handoff
    if (!task || !h?.discussion || h.previous === task.id) continue
    const root = byId.get(h.discussion)
    if (!root || root.author !== 'You' || root.channel.startsWith('@')) continue
    if (root.parent) {
      const original = byId.get(root.parent)
      if (!original || original.parent || original.channel !== root.channel) continue
      if (h.turn === 1 && h.previous === undefined && h.from === 'You') {
        const current = reply(task, root)
        if (current && current.created >= root.created) quotes.set(current, root)
      }
    }
    if (h.previous === undefined || h.turn < 2) continue
    const prior = sessions.get(h.previous)
    if (
      !prior?.handoff ||
      prior.profile !== h.from ||
      prior.handoff.turn !== h.turn - 1 ||
      prior.handoff.limit !== h.limit
    )
      continue
    const current = reply(task, root)
    const previous = reply(prior, root)
    if (current && previous && previous.created <= current.created) quotes.set(current, previous)
  }
  return quotes
}
