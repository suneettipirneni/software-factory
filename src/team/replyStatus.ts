import type { TeamPost } from '../../shared/contracts.ts'
import type { PendingReply } from './channelReply.ts'
import type { Location } from './feed.ts'
import { restoreTurn } from './recovery.ts'

export type ReplyItem = {
  post: TeamPost
  name: string
  location: Location
} & ({ phase: 'queued'; request: PendingReply } | { phase: 'paused' | 'uncertain' })

export function replyLocation(post: TeamPost): Location {
  const { channel, id, discussion, parent } = post
  // DMs and public channel sends stay in their timeline. Only a discussion
  // started as a standalone topic needs to open a new thread.
  const root = parent ?? (discussion?.askedIn || channel.startsWith('@') ? undefined : id)
  return { channel, focus: id, ...(root ? { parent: root } : {}) }
}

export function pendingReplies(repo: string, posts: TeamPost[], queue: PendingReply[]) {
  const byId = new Map<string, TeamPost | null>()
  const items = new Map<TeamPost, ReplyItem>()
  for (const post of posts) {
    if (post.repo === repo) byId.set(post.id, byId.has(post.id) ? null : post)
  }
  const requests = new Map(queue.filter((q) => q.repo === repo).map((q) => [q.attempt, q]))
  for (const p of byId.values()) {
    if (!p?.discussion) continue
    const { status, attempt } = p.discussion
    if (status.phase !== 'paused' && status.phase !== 'uncertain') continue
    const turn = restoreTurn(p)
    if (!turn) continue
    if (p.parent) {
      const root = byId.get(p.parent)
      if (!root || root.parent || root.channel !== p.channel) continue
    }
    const name = turn.speakers[turn.turns % turn.speakers.length].agent.name
    const item = { post: p, name, location: replyLocation(p) }
    const request = requests.get(attempt)
    if (
      request &&
      status.phase === 'paused' &&
      request.id === p.id &&
      request.thread === p.discussion.thread &&
      request.channel === p.channel &&
      request.body === p.body
    ) {
      items.set(p, { ...item, phase: 'queued', request })
    } else items.set(p, { ...item, phase: status.phase })
  }
  return items
}

// A saved ID is scoped to its project. Stale controls must not rewrite a
// newer checkpoint or another checkout's post with the same identifier.
export function editPost(
  posts: TeamPost[],
  post: TeamPost,
  patch: Partial<Pick<TeamPost, 'reaction' | 'pinned' | 'discussion'>>,
) {
  const matches = posts.filter((p) => p.repo === post.repo && p.id === post.id)
  if (matches.length !== 1 || matches[0] !== post) return posts
  return posts.map((p) => (p === post ? { ...post, ...patch } : p))
}
