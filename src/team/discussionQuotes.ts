import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'
import { groupExchange } from './groupExchange.ts'
import { matchesQuote } from './threadAsk.ts'
import { exchanges } from './exchanges.ts'
import { response } from './discussion.ts'

// Task numbers can be reused across projects or retained after a resume.
// Attribute a reply only while both journal entries still match their jobs.
export function discussionLinks(repo: string, posts: Update[], tasks: Task[]) {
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
  const finalReplies = new Map<Update, Update>()
  const parents = new Map<Update, Update>()
  const answers = new Map<string, Update>()
  const quotes = new Map<Update, Update>()
  const groupRoots = new Map<Update, Update>()
  for (const task of sessions.values()) {
    const h = task?.handoff
    if (!task?.job || !h?.discussion || h.previous === task.id) continue
    const root = byId.get(h.discussion)
    if (!root || root.author !== 'You') continue
    // Direct chats have one speaker and no public relay graph. Keep distinct
    // findings inline, since there is no separate thread to open for them.
    if (root.channel.startsWith('@')) {
      if (
        !root.parent &&
        task.profileId &&
        root.channel === '@' + task.profileId &&
        h.turn === 1 &&
        h.limit === 1 &&
        h.previous === undefined &&
        h.from === 'You'
      ) {
        const answer = reply(task, root)
        if (answer && answer.created >= root.created) {
          answers.set(task.job, answer)
          finalReplies.set(answer, root)
        }
      }
      continue
    }
    if (root.channelMode === 'group' && h.limit && h.limit > 1) {
      const group = groupExchange(
        root,
        h.turn,
        h.limit,
        task.id,
        (id) => sessions.get(id),
        (id) => byId.get(id),
        response,
      )
      if (!group || group.chain.some((t) => duplicateJobs.has(t.job!))) continue
      const current = group.replies.at(-1)
      if (!current || current.task !== task.id) continue
      const previous = group.replies.at(-2) ?? root
      parents.set(current, previous)
      answers.set(task.job, current)
      groupRoots.set(current, root)
      if (!root.discussion) finalReplies.set(current, root)
      continue
    }
    if (root.parent) {
      const original = byId.get(root.parent)
      if (!original || original.parent || original.channel !== root.channel) continue
    }
    if (h.turn === 1 && h.previous === undefined && h.from === 'You') {
      const current = reply(task, root)
      if (current && current.created >= root.created) {
        parents.set(current, root)
        answers.set(task.job, current)
        if (h.turn === h.limit) finalReplies.set(current, root)
        if (root.parent) quotes.set(current, root)
      }
    }
    if (h.previous === undefined || h.turn < 2) continue
    const prior = sessions.get(h.previous)
    if (
      !prior?.handoff ||
      prior.profile !== h.from ||
      prior.handoff.turn !== h.turn - 1 ||
      (h.limit === null && h.attempt === prior.handoff.attempt) ||
      prior.handoff.limit !== h.limit
    )
      continue
    const current = reply(task, root)
    const previous = reply(prior, root)
    if (
      current &&
      previous &&
      root.created <= previous.created &&
      previous.created <= current.created
    ) {
      parents.set(current, previous)
      answers.set(task.job, current)
      if (
        h.turn === h.limit ||
        (h.limit === null && h.attempt && current.discussionEnd === h.attempt)
      )
        finalReplies.set(current, root)
      quotes.set(current, previous)
    }
  }
  for (const answer of groupRoots.keys()) {
    const previous = parents.get(answer)
    if (previous) finalReplies.delete(previous)
  }
  // Keep actionable notes visible. Supporting notes remain searchable and
  // available in the thread once the corresponding full answer arrives.
  const supporting = new Set<Update>()
  const echoes = new Set<Update>()
  // The full answer remains in the saved discussion and job journal.
  // Collapse only the exact acknowledgment of that same human message.
  for (const [job, answer] of answers) {
    const task = answer.task !== undefined && sessions.get(answer.task)
    const root = finalReplies.get(answer) ?? parents.get(answer)
    if (!task || !root || root.author !== 'You' || task.handoff?.discussion !== root.id) continue
    if (
      task.entries.slice(task.base ?? 0).some((entry) => {
        const n = entry.teamUpdate
        const h = n?.human
        return (
          entry.kind === 'status' &&
          n &&
          h &&
          (n.kind === 'reaction' || n.kind === 'social') &&
          n.source === task.id &&
          n.job === job &&
          n.author === answer.author &&
          (!task.profileId || h.agent === task.profileId) &&
          n.repo === repo &&
          n.replyTo === root.id &&
          h.channel === root.channel &&
          h.parent === root.parent &&
          h.body === root.body &&
          h.created === root.created &&
          n.created >= root.created &&
          n.created <= answer.created &&
          entry.text === n.body &&
          n.body === answer.body.trim()
        )
      })
    ) {
      echoes.add(answer)
      supporting.add(answer)
    }
  }
  const recipients = new Map<string, string>()
  for (const p of byId.values()) {
    if (!p || p.reply?.type !== 'note') continue
    const n = p.reply.update
    const session = sessions.get(n.source)
    if (
      session?.profileId &&
      session.source === 'Codex' &&
      !session.side &&
      session.job === n.job &&
      !duplicateJobs.has(n.job) &&
      p.reply.state !== 'history' &&
      session.profile === n.author &&
      n.repo === repo &&
      p.task === n.source &&
      p.author === n.author &&
      p.body === n.body &&
      p.id === 'team-update-' + n.id
    )
      recipients.set(p.id, session.profileId)
    if (p.pinned) continue
    const answer = answers.get(n.job)
    if (
      answer &&
      (n.kind === 'finding' || n.kind === 'progress') &&
      !n.replyTo &&
      p.parent === answer.parent &&
      p.channel === answer.channel &&
      n.repo === repo &&
      n.source === answer.task &&
      p.task === n.source &&
      p.author === answer.author &&
      n.author === p.author &&
      n.body === p.body &&
      n.created === p.created &&
      p.created <= answer.created &&
      p.id === 'team-update-' + n.id
    ) {
      if (!p.channel.startsWith('@') || answer.body.trim() === p.body.trim()) supporting.add(p)
      if (answer.body.trim() === p.body.trim()) echoes.add(p)
    }
  }
  // A historical label can now belong to someone else. Only tie a saved
  // answer to a current profile after verifying its exact turn above.
  for (const answer of parents.keys()) {
    if (answer.task === undefined) continue
    const profile = sessions.get(answer.task)?.profileId
    if (profile) recipients.set(answer.id, profile)
  }
  // A causal link supports receipts and follow-ups even when the exchange
  // reads as ordinary channel traffic. Only interrupted exchanges need a thread.
  const inline = new Set<Update>()
  const last = new Map<string, Update>()
  for (const p of posts) {
    if (p.repo !== repo || p.channel.startsWith('@') || supporting.has(p)) continue
    const prior = last.get(p.channel)
    last.set(p.channel, p)
    if (!prior || !p.parent) continue
    const source = parents.get(p)
    if (
      (source === prior &&
        ((prior.author === 'You' && (!prior.parent || prior.channelMode)) ||
          (groupRoots.has(p) && inline.has(prior)))) ||
      (p.channelMode === 'conversation' && p.quoted && matchesQuote(prior, p.quoted))
    )
      inline.add(p)
  }
  return {
    inline,
    finalReplies,
    quotes,
    parents,
    exchanges: exchanges(parents),
    supporting,
    echoes,
    recipients,
  }
}

export function discussionQuotes(repo: string, posts: Update[], tasks: Task[]) {
  return discussionLinks(repo, posts, tasks).quotes
}
