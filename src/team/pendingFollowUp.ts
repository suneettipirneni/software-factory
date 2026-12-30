import type { TeamPost, RecordItem } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'
import type { DiscussionTurn, Plan } from './discussion.ts'
import { discussionLinks } from './discussionQuotes.ts'
import { threadContext, quoteReply, matchesQuote } from './threadAsk.ts'
import { directChat } from './directChat.ts'

type Target = { profile: string; attempt: string; question: ReturnType<typeof quoteReply> }
type Route = { phase: 'ready'; plan: Plan; name: string } | { phase: 'unavailable'; reason: string }

// Only pin the question at send time. The answer may not exist yet.
export function pendingFollowUp(
  target: Target,
  repo: string,
  channel: string,
  agents: RecordItem[],
  posts: TeamPost[],
): Route {
  const roots = posts.filter((p) => p.repo === repo && p.id === target.question.id)
  const root = roots[0]
  const chat = directChat('@' + target.profile, repo, agents, true, false)
  if (
    roots.length !== 1 ||
    root.parent ||
    root.author !== 'You' ||
    root.channel !== channel ||
    !matchesQuote(root, target.question) ||
    (root.discussion && root.discussion.attempt !== target.attempt) ||
    chat.phase !== 'ready'
  )
    return {
      phase: 'unavailable',
      reason: 'The original question or recipient changed. Clear the reply target to start fresh.',
    }
  const context = threadContext(repo, channel, root.id, [{ ...root, discussion: undefined }])
  if (context.phase !== 'ready') return context
  return {
    phase: 'ready',
    name: chat.agent.name,
    plan: { ...chat.plan, askedIn: channel, thread: context.brief, after: target.attempt },
  }
}

// Run after flushing the journal, including on manual recovery. Never substitute
// the newest answer, a later retry on this root, or another profile's message.
export function resolveFollowUp(
  turn: DiscussionTurn,
  posts: TeamPost[],
  tasks: Task[],
): DiscussionTurn {
  if (!turn.after) return turn
  const { root, thread, after } = turn
  const reject = () => {
    throw Error(
      'The earlier reply is unavailable. Reopen the original conversation before sending.',
    )
  }
  const matches = tasks.filter((t) => t.repo === root.repo && t.handoff?.attempt === after)
  const task = matches[0]
  if (
    !thread ||
    turn.limit !== 1 ||
    turn.askedIn !== root.channel ||
    thread.parent !== root.parent ||
    thread.repo !== root.repo ||
    thread.channel !== root.channel ||
    matches.length !== 1 ||
    task.profileId !== turn.speakers[0].agent.id ||
    task.handoff?.limit !== 1 ||
    task.handoff.discussion !== thread.parent
  )
    return reject()
  const { parents } = discussionLinks(root.repo, posts, tasks)
  const pair = [...parents].find(([answer]) => answer.task === task.id)
  if (!pair) return reject()
  const [answer, question] = pair
  if (
    question.parent ||
    question.id !== thread.parent ||
    question.channel !== root.channel ||
    question.discussion ||
    question.created > root.created ||
    thread.messages.length !== 1 ||
    thread.messages[0].body !== quoteReply(question).body
  )
    return reject()
  const context = threadContext(
    root.repo,
    root.channel,
    question.id,
    [question, answer],
    quoteReply(answer),
    parents,
  )
  if (context.phase !== 'ready') return reject()
  return { ...turn, after: undefined, thread: context.brief }
}
