import type { Update } from './feed.ts'

// Mirror journal messages, never assignments or ordinary posts. Keep their
// original destination so opening one can only reply in the source thread.
export function projectChat(repo: string, posts: Update[]) {
  const roots = new Map<string, Update | null>()
  const notes = new Map<string, Update | null>()
  const live: Update[] = []
  for (const post of posts) {
    if (post.repo !== repo) continue
    if (!post.parent) roots.set(post.id, roots.has(post.id) ? null : post)
    if (
      post.work?.following &&
      post.work.source === 'Codex' &&
      post.work.repo === repo &&
      !post.work.side &&
      post.work.job &&
      post.phase === 'Active'
    )
      live.push(post)
    if (post.reply?.type !== 'note') continue
    const n = post.reply.update
    if (
      n.repo !== repo ||
      n.source !== post.task ||
      n.author !== post.author ||
      post.id !== 'team-update-' + n.id
    )
      continue
    notes.set(n.id, notes.has(n.id) ? null : post)
  }
  const quotes = new Map<Update, Update>()
  const mirrors: Update[] = []
  for (const post of notes.values()) {
    if (post?.reply?.type !== 'note' || !post.parent) continue
    const root = roots.get(post.parent)
    if (!root || root.channel !== post.channel) continue
    const n = post.reply.update
    const prev = n.replyTo && notes.get(n.replyTo)
    if (
      prev &&
      prev !== post &&
      prev.channel === post.channel &&
      prev.parent === post.parent &&
      prev.created <= post.created &&
      prev.task !== post.task
    )
      quotes.set(post, prev)
    if (
      post.channel === 'goals' &&
      (root.work?.goal || root.builder) &&
      post.reply.state !== 'history'
    )
      mirrors.push(post)
  }
  return {
    quotes,
    mirrors: mirrors.slice(-60),
    live: live.filter((p) => roots.get(p.parent ?? p.id)?.channel === p.channel),
  }
}
