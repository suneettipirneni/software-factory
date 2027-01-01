import { quietAnswer } from './discussion.ts'
import type { TeamPost, RecordItem } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'
import type { DiscussionTurn, Plan } from './discussion.ts'
import { discussionLinks } from './discussionQuotes.ts'
import { threadContext, quoteReply, matchesQuote } from './threadAsk.ts'
import { directChat } from './directChat.ts'

type Target = {
  parent?: string
  profile: string
  attempt: string
  question: ReturnType<typeof quoteReply>
}
type Route = { phase: 'ready'; plan: Plan; name: string } | { phase: 'unavailable'; reason: string }

// Only pin the question at send time. The answer may not exist yet.
export function pendingFollowUp(
  target: Target,
  repo: string,
  channel: string,
  agents: RecordItem[],
  posts: TeamPost[],
  parents?: ReadonlyMap<TeamPost, TeamPost>,
): Route {
  const roots = posts.filter((p) => p.repo === repo && p.id === target.question.id)
  const root = roots[0]
  const chat = directChat('@' + target.profile, repo, agents, true, false)
  if (
    roots.length !== 1 ||
    root.parent !== target.parent ||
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
  const question = { ...root, discussion: undefined }
  const context = root.parent
    ? threadContext(
        repo,
        channel,
        root.parent,
        posts.map((row) => (row === root ? question : row)),
        target.question,
        parents,
      )
    : threadContext(repo, channel, root.id, [question])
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
    task.handoff.discussion !== (thread.focus ?? thread.parent)
  )
    return reject()
  const { parents } = discussionLinks(root.repo, posts, tasks)
  const pair = [...parents].find(([answer]) => answer.task === task.id)
  const original = posts.filter((p) => p.repo === root.repo && p.id === task.handoff?.discussion)
  const quiet = !pair && original.length === 1 && quietAnswer(original[0], task)
  if (!pair && !quiet) return reject()
  const [answer, question] = pair ?? [undefined, original[0]]
  if (
    (question.parent ?? question.id) !== thread.parent ||
    question.id !== (thread.focus ?? thread.parent) ||
    question.channel !== root.channel ||
    question.discussion ||
    question.created > root.created ||
    thread.messages.at(-1)?.id !== question.id
  )
    return reject()
  // Reconstruct only the chain selected at send time. A sibling reply can
  // arrive while we wait, but it cannot join the prompt.
  const ids = new Set(thread.messages.map((m) => m.id))
  const chain = posts.filter((p) => p.repo === root.repo && ids.has(p.id))
  if (chain.length !== ids.size) return reject()
  for (const row of chain) {
    const saved = thread.messages.find((m) => m.id === row.id)
    if (
      !saved ||
      row.author !== saved.author ||
      row.channel !== root.channel ||
      quoteReply(row).body !== saved.body ||
      (row.author !== 'You' && !parents.has(row))
    )
      return reject()
  }
  // Preserve only the selected human context when there is no text to quote.
  if (!answer) return { ...turn, after: undefined }
  const quote = quoteReply(answer)
  if (root.quoted && !matchesQuote(answer, root.quoted)) return reject()
  const context = threadContext(
    root.repo,
    root.channel,
    thread.parent,
    [...chain, answer],
    quote,
    parents,
  )
  if (context.phase !== 'ready') return reject()
  const expected = [
    thread.parent,
    ...[...thread.messages.slice(1).map((m) => m.id), answer.id].slice(-6),
  ]
  if (
    context.brief.messages.length !== expected.length ||
    context.brief.messages.some((m, i) => m.id !== expected[i])
  )
    return reject()
  return { ...turn, root: { ...root, quoted: quote }, after: undefined, thread: context.brief }
}
