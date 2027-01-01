import { parseQuestion } from '../../shared/production/questions.ts'
import { noticeKey, type Update } from '../team/feed.ts'
import { matchesQuote } from '../team/threadAsk.ts'
import { threadKey } from '../team/following.ts'
import type { Inbox } from '../team/Inbox.tsx'
import type { ComparisonRequest } from '../team/comparisonThreads.ts'

export const titles = {
  question: 'Question',
  blocked: 'Blocked',
  review: 'Review requested',
  direct: 'Direct message',
  reply: 'Reply',
  update: 'Team update',
}
export type Kind = keyof typeof titles
export type Signal = {
  key: string
  kind: Kind
  post: Update
  detail: string
  unread: boolean
  important: boolean
  answered?: boolean
  decision?: boolean
  request?: ComparisonRequest
}
type Feed = Pick<
  Inbox,
  'repo' | 'rows' | 'updates' | 'actions' | 'unread' | 'following' | 'relays'
> & { comparisons: Pick<Inbox['comparisons'], 'requests'> }

// Only retain a version stamp. Finding keys and question text can contain
// private details. Read all previews and routes from the current inbox.
function version(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}
function stamp(post: Update, kind: Kind, revision: string) {
  return JSON.stringify([post.channel, post.id, post.created, kind, version(revision)])
}
export function questionKey(post: Update, ticket: string, question: string) {
  return stamp(post, 'question', JSON.stringify([ticket, question]))
}

export function signals(feed: Feed) {
  const pending = new Set(feed.unread)
  // The user can accept or decline a proposal before the viewport receipt
  // fires. Retire just that quoted message, never a later question on it.
  const responses = new Map<string, Update>()
  for (const row of feed.rows) {
    if (row.repo === feed.repo && row.author === 'You' && row.quoted)
      responses.set(row.quoted.id, row)
  }
  const actions = new Map(feed.actions.map((a) => [a.post, a]))
  const result = new Map<string, Signal>()
  for (const request of feed.comparisons.requests) {
    const post = request.post
    if (post.repo !== feed.repo) continue
    const kind = request.question ? 'question' : request.failed ? 'blocked' : 'review'
    const key = request.question
      ? questionKey(post, request.id, request.detail)
      : stamp(post, kind, JSON.stringify([request.id, request.label, request.detail]))
    result.set(key, {
      key,
      kind,
      post,
      request,
      important: true,
      unread: false,
      detail: request.question ? request.detail : request.title,
    })
  }
  // An agent blocker and its session have one actionable destination.
  for (const post of new Set([...actions.keys(), ...feed.updates])) {
    if (post.repo !== feed.repo || feed.relays.echoes.has(post)) continue
    const action = actions.get(post)
    const note = post.reply?.type === 'note' ? post.reply : undefined
    const direct = post.channel.startsWith('@')
    const final = feed.relays.finalReplies.has(post)
    const followed = post.parent && feed.following.has(threadKey(post.channel, post.parent))
    const body = post.body.trim()
    let kind: Kind
    if (action) {
      switch (action.kind) {
        case 'Decision':
          kind = 'review'
          break
        case 'Failure':
        case 'Blocker':
        case 'Discussion':
          kind = 'blocked'
          break
        case 'Friction':
          kind = action.priority === 'High' || action.priority === 'Urgent' ? 'blocked' : 'update'
          break
      }
    } else {
      if (
        post.author === 'You' ||
        post.author === 'Factory' ||
        post.work ||
        post.builder ||
        post.finding
      )
        continue
      if (note && (note.state !== 'current' || note.answeredBy || note.update.kind === 'blocker'))
        continue
      if (final && (body.endsWith('?') || parseQuestion(body))) kind = 'question'
      else if (direct) kind = 'direct'
      else if (post.parent && !note) kind = 'reply'
      else kind = 'update'
    }
    const response = responses.get(post.id)
    const answered =
      !action &&
      !!response?.quoted &&
      response.channel === post.channel &&
      response.created >= post.created &&
      matchesQuote(post, response.quoted)
    const key = stamp(post, kind, noticeKey(post))
    const important =
      kind === 'review' ||
      kind === 'blocked' ||
      kind === 'question' ||
      kind === 'direct' ||
      final ||
      !!followed
    result.set(key, {
      key,
      kind,
      post,
      important,
      decision: !!action,
      answered,
      unread: pending.has(post),
      detail:
        action?.kind === 'Discussion'
          ? action.reason
          : post.work?.title || body || action?.reason || '',
    })
  }
  return result
}

export function channelName(post: Update) {
  return post.channel.startsWith('@') ? 'Direct message' : '#' + post.channel
}
export function summary(signal: Signal) {
  if (signal.answered) return signal.post.author + ' · Replied'
  if (signal.request)
    return signal.request.question ? 'The team needs your input' : signal.request.label
  switch (signal.kind) {
    case 'question':
      return signal.post.author + ' has a question'
    case 'blocked':
      if (signal.post.discussion) return 'Discussion needs attention'
      return signal.post.author + ' needs your help'
    case 'review':
      return signal.post.author + ' is ready for review'
    default:
      return signal.post.author
  }
}
export function excerpt(text: string) {
  return text
    .slice(0, 400)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*#\x60_]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
