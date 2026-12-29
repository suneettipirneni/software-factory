import type { RecordItem, TeamPost } from '../../shared/contracts.ts'
import type { Plan } from './discussion.ts'
import { agentInstructionLimit } from '../../shared/pipelines.ts'

export function directChannel(agent: RecordItem) {
  return '@' + agent.id
}
export type Chat =
  | { phase: 'channel' }
  | { phase: 'unavailable'; reason: string }
  | { phase: 'waiting'; agent: RecordItem; reason: string }
  | { phase: 'ready'; agent: RecordItem; plan: Plan }

export function directChat(
  channel: string,
  repo: string,
  agents: RecordItem[],
  connected: boolean,
  busy: boolean,
): Chat {
  if (!channel.startsWith('@')) return { phase: 'channel' }
  const matches = agents.filter(
    (a) =>
      directChannel(a) === channel &&
      a.kind === 'Agents' &&
      (a.repo === undefined || a.repo === repo),
  )
  const agent = matches[0]
  if (
    matches.length !== 1 ||
    !agent.id ||
    channel.length > 300 ||
    agent.body.length > agentInstructionLimit
  )
    return {
      phase: 'unavailable',
      reason: 'This profile is missing, ambiguous or unavailable. Your draft is saved locally.',
    }
  if (!connected || busy)
    return {
      phase: 'waiting',
      agent,
      reason: !connected
        ? 'Connect this project to send a message.'
        : 'Wait for the current conversation to finish. You can keep typing.',
    }
  return {
    phase: 'ready',
    agent,
    plan: { repo, limit: 1, speakers: [{ agent: { ...agent }, assignments: [] }] },
  }
}

// Include only completed exchanges in this project before the current message.
// Replaying an interrupted send must never pick up a later conversation.
export function directHistory(root: TeamPost, posts: TeamPost[]) {
  const rows = posts.filter((p) => p.repo === root.repo && p.channel === root.channel)
  const index = rows.findIndex((p) => p.id === root.id)
  if (index < 1) return ''
  const pairs = new Map<string, TeamPost>()
  const lines: string[] = []
  // A queued question may precede the previous answer in the journal.
  // Bound the questions by send order, then join only their own replies.
  for (const [i, p] of rows.entries()) {
    if (i < index && !p.parent && p.author === 'You' && !p.assignment) {
      pairs.set(p.id, p)
      continue
    }
    if (!p.parent || !p.task || !p.id.startsWith('discussion-' + p.parent + '-')) continue
    const q = pairs.get(p.parent)
    if (!q) continue
    pairs.delete(p.parent)
    lines.push(JSON.stringify({ question: q.body.slice(0, 1600), answer: p.body.slice(0, 2200) }))
  }
  const selected: string[] = []
  let remaining = 24000
  for (const line of lines.slice(-6).reverse()) {
    if (line.length + 1 > remaining) break
    selected.unshift(line)
    remaining -= line.length + 1
  }
  return selected.join('\n')
}
