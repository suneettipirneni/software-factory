import type { TeamFollow } from '../../shared/contracts.ts'
import { noticeKey, type Update, type Location } from './feed.ts'

export function threadKey(channel: string, id: string) {
  return JSON.stringify([channel, id])
}

export function subscriptions(rows: TeamFollow[], repo: string) {
  return new Set(
    rows.filter((row) => row.repo === repo).map((row) => threadKey(row.channel, row.root)),
  )
}

export function updateFollows(rows: TeamFollow[], repo: string, post: Update, enabled: boolean) {
  if (post.repo !== repo || post.parent || !repo || !post.channel || !post.id) return rows
  const id = JSON.stringify([repo, post.channel, post.id])
  if (rows.some((row) => row.id === id) === enabled) return rows
  return enabled
    ? [...rows, { id, repo, channel: post.channel, root: post.id }]
    : rows.filter((row) => row.id !== id)
}

function closed(p: Update) {
  return (
    p.phase === 'Resolved' ||
    p.phase === 'Closed' ||
    p.goalState === 'stopped' ||
    p.work?.stage === 'Done' ||
    p.work?.decision === 'Approved' ||
    p.work?.decision === 'Requeued'
  )
}

export type FollowedThread = {
  root: Update
  latest?: Update
  unread: Update[]
  state: 'unread' | 'caught-up' | 'resolved' | 'archived'
}

// Derive the lifecycle from current rows so reopening a finding or retrying
// a session restores its follow without retaining a stale copy of its text.
export function followedThreads(repo: string, rows: Update[], ids: Set<string>, unread: Update[]) {
  const threads = new Map<string, FollowedThread>()
  if (!ids.size) return threads
  const pending = new Set(unread.filter((p) => p.repo === repo).map(noticeKey))
  for (const root of rows) {
    if (root.repo !== repo || root.parent) continue
    const key = threadKey(root.channel, root.id)
    if (!ids.has(key)) continue
    const state =
      root.phase === 'Resolved'
        ? 'resolved'
        : root.phase === 'Handed off' || closed(root)
          ? 'archived'
          : 'caught-up'
    threads.set(key, { root, state, unread: [] })
  }
  for (const p of rows) {
    if (p.repo !== repo || !p.parent || p.phase === 'Handed off') continue
    const thread = threads.get(threadKey(p.channel, p.parent))
    if (!thread) continue
    // A pipeline's original session can be Done while its latest job is live.
    if (
      (thread.root.phase === 'Handed off' || thread.root.builder?.phase === 'thread') &&
      p.work?.goal &&
      p.work.goal === (thread.root.work?.goal ?? thread.root.builder?.goal)
    )
      thread.state = closed(p) ? 'archived' : 'caught-up'
    if (p.builder?.phase === 'approval') thread.state = 'caught-up'
    else if (!p.work && p.reply?.type !== 'note' && (p.author === 'Factory' || p.author === 'You'))
      continue
    thread.latest = p
    if (!closed(p) && pending.has(noticeKey(p))) thread.unread.push(p)
  }
  for (const t of threads.values()) {
    if (t.state === 'resolved' || t.state === 'archived') t.unread = []
    else if (t.unread.length) t.state = 'unread'
  }
  return threads
}

export function readOnVisit(
  unread: Update[],
  location: Location,
  following: Map<string, FollowedThread>,
) {
  return unread.filter((p) => {
    if (p.channel !== location.channel) return false
    if (location.parent) return (p.parent ?? p.id) === location.parent
    return !p.parent || !following.get(threadKey(p.channel, p.parent))?.unread.includes(p)
  })
}
