import { validChannel } from '../../shared/branchDiscussion.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'

// An optional participant can read without publishing a message. Verify
// every intervening job even if its response never appeared in the feed.
export function groupExchange<T extends TeamPost>(
  root: T,
  count: number,
  limit: number,
  last: number | undefined,
  session: (id: number) => Task | null | undefined,
  post: (id: string) => T | null | undefined,
  response: (task: Task) => string | undefined,
) {
  if (
    root.channelMode !== 'group' ||
    !validChannel.test(root.channel) ||
    root.channel === 'goals' ||
    root.parent ||
    count < 1 ||
    count > limit ||
    limit > 10
  )
    return
  const chain: Task[] = []
  const attempts = new Set<string>()
  const people = new Set<string>()
  let id = last
  for (let turn = count; turn > 0; turn--) {
    if (id === undefined) return
    const task = session(id)
    const h = task?.handoff
    if (
      !task ||
      !task.job ||
      !task.profileId ||
      people.has(task.profileId) ||
      task.repo !== root.repo ||
      task.source !== 'Codex' ||
      task.access !== 'read-only' ||
      task.side ||
      task.goal ||
      task.following ||
      task.outcome !== 'completed' ||
      !h?.attempt ||
      attempts.has(h.attempt) ||
      h.channel !== root.channel ||
      h.discussion !== root.id ||
      h.topic !== root.body ||
      h.turn !== turn ||
      h.limit !== limit ||
      (chain.length > 0 && chain[0].handoff?.from !== task.profile) ||
      (turn === 1 && (h.from !== 'You' || h.previous !== undefined))
    )
      return
    attempts.add(h.attempt)
    people.add(task.profileId)
    chain.unshift(task)
    id = h.previous
  }
  const replies: T[] = []
  for (const task of chain) {
    const text = response(task)
    if (!text) return
    const answer = post('discussion-' + root.id + '-' + task.job)
    const prior = replies.at(-1)
    if (prior && silent(text, prior.body)) {
      if (answer) return
      continue
    }
    if (
      !answer ||
      answer.channel !== root.channel ||
      answer.repo !== root.repo ||
      answer.task !== task.id ||
      answer.parent !== root.id ||
      answer.author !== task.profile ||
      answer.body !== text ||
      answer.created < (prior ?? root).created
    )
      return
    replies.push(answer)
  }
  return { chain, replies }
}

export function silent(text: string, previous?: string) {
  return text.trim() === '[[pass]]' || text.trim() === previous?.trim()
}
