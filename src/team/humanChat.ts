import { matchesHuman, isSocial, isReactionEmoji } from '../../shared/teamUpdate.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'

// Keep saved posts intact for pin/edit identity checks. These are display
// annotations only, outside the inbox, responder inputs and work evidence.
export function humanChat(
  repo: string,
  posts: TeamPost[],
  tasks: Task[],
  rooms?: Map<string, import('./issueChannels').IssueChannel>,
) {
  const reactions = new Map<TeamPost, NonNullable<Update['reactions']>>()
  const messages: Update[] = []
  const seen = new Set<string>()
  const index = new Map<string, TeamPost | null>()
  const owners = new Set<string>()
  const duplicates = new Set<string>()
  for (const t of tasks) {
    if (t.repo !== repo || !t.job) continue
    for (const key of ['task:' + t.id, 'job:' + t.job]) {
      if (owners.has(key)) duplicates.add(key)
      owners.add(key)
    }
  }
  for (const task of tasks) {
    if (
      task.repo !== repo ||
      task.side ||
      task.source !== 'Codex' ||
      !task.job ||
      duplicates.has('task:' + task.id) ||
      duplicates.has('job:' + task.job)
    )
      continue
    let previous: (typeof task.entries)[number]['previousHuman']
    for (let i = task.entries.length - 1; i >= 0; i--) {
      const entry = task.entries[i]
      if (entry.kind === 'user' && !entry.steeringId) previous = entry.previousHuman
      const n = entry.teamUpdate
      const h = n?.human
      if (
        !n ||
        !h ||
        !n.replyTo ||
        !isSocial(n) ||
        n.source !== task.id ||
        n.repo !== repo ||
        (i < (task.base ?? 0)
          ? !previous ||
            previous.job !== n.job ||
            (previous.note !== n.id && !previous.additional?.includes(n.id)) ||
            owners.has('job:' + n.job)
          : n.job !== task.job) ||
        n.author !== task.profile ||
        (task.profileId && task.profileId !== h.agent) ||
        entry.kind !== 'status' ||
        entry.text !== n.body ||
        n.created < h.created ||
        (task.handoff && task.handoff.channel !== h.channel) ||
        (task.delegation && task.delegation.channel !== h.channel)
      )
        continue
      if (!index.size)
        for (const p of posts) if (p.repo === repo) index.set(p.id, index.has(p.id) ? null : p)
      const post = index.get(n.replyTo)
      if (
        !post ||
        !matchesHuman(post, h) ||
        (h.parent && index.get(h.parent)?.channel !== h.channel)
      )
        continue
      const key = JSON.stringify([h.agent, post.id])
      if (seen.has(key)) continue
      seen.add(key)
      if (n.kind === 'reaction') {
        const list = reactions.get(post) ?? []
        list.push({ agent: h.agent, author: n.author, body: n.body })
        reactions.set(post, list)
      } else
        messages.push({
          id: 'team-update-' + n.id,
          repo,
          channel: h.channel,
          parent: h.parent,
          author: n.author,
          body: n.body,
          created: n.created,
          reply: { type: 'note', state: 'conversation', update: n },
        })
    }
  }
  if (rooms?.size) {
    if (!index.size)
      for (const p of posts) if (p.repo === repo) index.set(p.id, index.has(p.id) ? null : p)
    for (const { anchor, ticket } of rooms.values()) {
      if (anchor.repo !== repo) continue
      for (const row of ticket.worklog ?? []) {
        const reaction = row.humanReaction
        if (
          !reaction ||
          row.kind !== 'reaction' ||
          !isReactionEmoji(row.text) ||
          row.agent !== reaction.target.agent
        )
          continue
        const p = index.get(reaction.post)
        if (
          !p ||
          p.channel !== anchor.channel ||
          !matchesHuman(p, reaction.target) ||
          p.created > row.at
        )
          continue
        const key = JSON.stringify([row.agent, p.id])
        if (seen.has(key)) continue
        seen.add(key)
        const list = reactions.get(p) ?? []
        list.push({ agent: row.agent, author: row.name, body: row.text })
        reactions.set(p, list)
      }
    }
  }
  return { reactions, messages }
}
