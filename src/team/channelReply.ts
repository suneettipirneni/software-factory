import type { RecordItem } from '../../shared/contracts.ts'
import { builtins } from '../../shared/pipelines.ts'
import { validChannel } from '../../shared/branchDiscussion.ts'
import type { Plan } from './discussion.ts'
import { directChannel, directChat } from './directChat.ts'
import type { ThreadContext } from './threadAsk.ts'

type Route =
  | { phase: 'local' }
  | { phase: 'unavailable'; reason: string }
  | { phase: 'ready'; plan: Plan; name: string }

// Only the human send gesture may run this plan. Never subscribe to feed
// changes to initiate replies: a receipt, replay or agent note isn't a send.
export function channelReply(
  repo: string,
  channel: string,
  agents: RecordItem[],
  context?: ThreadContext,
  recipients?: ReadonlyMap<string, string>,
): Route {
  if (!validChannel.test(channel)) return { phase: 'local' }
  if (context?.phase === 'unavailable') return context
  const brief = context?.brief
  if (brief && (brief.channel !== channel || brief.repo !== repo))
    return { phase: 'unavailable', reason: 'Reopen this thread to send.' }
  const profiles = agents.filter((a) => a.kind === 'Agents' && (!a.repo || a.repo === repo))
  const target = brief?.focus
    ? brief.messages.find((m) => m.id === brief.focus)
    : brief?.messages.findLast((m) => m.author !== 'You' && m.author !== 'Factory')
  const author = target?.author
  const savedAnswer = target?.id.startsWith('discussion-') || target?.id.startsWith('team-update-')
  const profileId = target && recipients?.get(target.id)
  const role = channel === 'engineering' ? 'Builder' : channel === 'review' ? 'Reviewer' : 'Lead'
  const byName =
    author && author !== 'You' && author !== 'Factory'
      ? profiles.filter((a) => a.name === author)
      : []
  const owner =
    role === 'Lead'
      ? profiles.find((a) => a.id === 'lead-delivery' && a.role === 'Lead')
      : undefined
  const preferred = owner ? [owner] : profiles.filter((a) => a.id === builtins[role])
  const verified = profileId ? profiles.filter((a) => a.id === profileId) : []
  if (savedAnswer && verified.length !== 1)
    return {
      phase: 'unavailable',
      reason: 'The original agent is unavailable. Mention an agent to continue.',
    }
  const candidates = savedAnswer
    ? verified
    : byName.length
      ? byName
      : preferred.length
        ? preferred
        : profiles.filter((a) => a.id === builtins.Lead)
  if (candidates.length !== 1)
    return { phase: 'unavailable', reason: 'Mention a specific agent to get a reply.' }
  const agent = candidates[0]
  const chat = directChat(directChannel(agent), repo, profiles, true, false)
  if (chat.phase !== 'ready')
    return { phase: 'unavailable', reason: 'Choose another agent for this channel.' }
  return {
    phase: 'ready',
    name: agent.name,
    plan: { ...chat.plan, askedIn: channel, thread: brief },
  }
}

// Plain goal posts are local. Only an explicit reply to a verified note
// or discussion answer can start a separate, read-only conversation.
export function goalReply(
  repo: string,
  parent: string,
  quote: string,
  agents: RecordItem[],
  context: ThreadContext,
  recipients: ReadonlyMap<string, string>,
  availability: 'ready' | 'offline' | 'busy' | 'missing',
): Route | undefined {
  if (!quote.startsWith('team-update-') && !quote.startsWith('discussion-')) return
  if (context.phase === 'unavailable') return context
  if (availability === 'offline')
    return { phase: 'unavailable', reason: 'Open this checkout to ask the agent.' }
  if (availability === 'busy')
    return { phase: 'unavailable', reason: 'Wait for the current Team conversation to finish.' }
  const { brief } = context
  if (
    availability === 'missing' ||
    brief.parent !== parent ||
    brief.focus !== quote ||
    brief.messages.filter((m) => m.id === quote).length !== 1
  )
    return { phase: 'unavailable', reason: 'Reopen the goal thread and select the message again.' }
  return channelReply(repo, 'goals', agents, context, recipients)
}

// A paused checkpoint survives restart. Only the window that received the
// operator's send gesture holds authority to start it automatically.
export type PendingReply = {
  id: string
  repo: string
  channel: string
  attempt: string
  thread?: Plan['thread']
  body: string
}
type QueueEvent =
  | { type: 'enqueue'; request: PendingReply }
  | { type: 'cancel' | 'take'; request: PendingReply }
  | { type: 'pause' }
export function replyQueue(queue: PendingReply[], event: QueueEvent): PendingReply[] {
  if (event.type === 'pause') return queue.length ? [] : queue
  const item = event.request
  if (event.type === 'enqueue') {
    if (queue.some((p) => p.id === item.id || p.attempt === item.attempt)) return queue
    return [...queue, item]
  }
  if (event.type === 'take' && queue[0] !== item) return queue
  return queue.includes(item) ? queue.filter((p) => p !== item) : queue
}
