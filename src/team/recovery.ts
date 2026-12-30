import {
  discussionCheckpoint,
  type DiscussionCheckpoint,
} from '../../shared/discussionCheckpoint.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'
import { speaker, response, type DiscussionTurn, type DiscussionState } from './discussion.ts'

type Topic = TeamPost
export function checkpoint(turn: DiscussionTurn, status: DiscussionCheckpoint['status']) {
  return discussionCheckpoint.parse({
    root: turn.root.id,
    repo: turn.root.repo,
    channel: turn.root.channel,
    attempt: turn.attempt,
    team: turn.team,
    askedIn: turn.askedIn,
    after: turn.after,
    history: turn.history,
    thread: turn.thread,
    // Older profiles omit effort. Persist the same fallback used by turnRequest.
    speakers: turn.speakers.map(({ agent, assignments }) => ({
      agent: { ...agent, effort: agent.effort ?? 'medium' },
      assignments,
    })),
    turns: turn.turns,
    previous: turn.previous,
    limit: turn.limit,
    status,
  })
}

export function restoreTurn(post: Topic): DiscussionTurn | undefined {
  const { discussion, ...root } = post
  if (
    !discussion ||
    root.author !== 'You' ||
    root.parent !== discussion.thread?.parent ||
    !root.body.trim() ||
    root.body.length > 9000
  )
    return
  const parsed = discussionCheckpoint.safeParse(discussion)
  if (!parsed.success) return
  const c = parsed.data
  if (root.id !== c.root || root.repo !== c.repo || root.channel !== c.channel) return
  return {
    root,
    repo: c.repo,
    team: c.team,
    ...(c.history !== undefined ? { history: c.history } : {}),
    ...(c.thread ? { thread: c.thread } : {}),
    ...(c.after ? { after: c.after } : {}),
    ...(c.askedIn ? { askedIn: c.askedIn } : {}),
    speakers: c.speakers,
    turns: c.turns,
    previous: c.previous,
    limit: c.limit,
    attempt: c.attempt,
  }
}

// A local session number can survive a manual resume. Match the exact
// operator topic, launch attempt, attribution and runner job before observing.
function matches(turn: DiscussionTurn, task: Task) {
  const h = task.handoff
  return (
    task.source === 'Codex' &&
    task.access === 'read-only' &&
    task.repo === turn.root.repo &&
    task.job &&
    task.profileId === speaker(turn).agent.id &&
    task.profile === speaker(turn).agent.name &&
    (task.base === undefined || task.base <= 1) &&
    h &&
    'discussion' in h &&
    h.discussion === turn.root.id &&
    'attempt' in h &&
    h.attempt === turn.attempt &&
    h.from === (turn.previous === undefined ? 'You' : speaker(turn, -1).agent.name) &&
    h.previous === turn.previous &&
    h.channel === turn.root.channel &&
    h.topic === turn.root.body &&
    h.limit === turn.limit &&
    h.turn === turn.turns + 1
  )
}

export function recoverDiscussion(
  posts: Topic[],
  tasks: Task[],
): { posts: Topic[]; state: DiscussionState } {
  let state: DiscussionState = { phase: 'idle' }
  // Observe a known live session first. Older lost acknowledgements must
  // never displace the active discussion or become new launch requests.
  function restore(p: Topic): Topic {
    if (!p.discussion) return p
    const turn = restoreTurn(p)
    if (!turn) return { ...p, discussion: undefined }
    const status = p.discussion.status
    if (status.phase === 'paused' || (status.phase === 'uncertain' && !status.requestId)) return p
    const candidates = tasks.filter((t) => matches(turn, t))
    const task = candidates[0]
    if (
      candidates.length !== 1 ||
      tasks.filter((t) => t.id === task.id).length !== 1 ||
      !task.job ||
      tasks.filter((t) => t.job === task.job).length !== 1 ||
      (status.phase === 'uncertain' && status.requestId !== task.job) ||
      (status.phase === 'watching' && (status.current !== task.id || status.job !== task.job))
    ) {
      return { ...p, discussion: checkpoint(turn, { phase: 'uncertain' }) }
    }
    if (state.phase !== 'idle') {
      if (status.phase === 'uncertain') return p
      return { ...p, discussion: checkpoint(turn, { phase: 'uncertain' }) }
    }
    state = {
      phase: 'canceled' in status && status.canceled ? 'interrupt-failed' : 'reattached',
      turn,
      current: task.id,
      job: task.job,
    }
    return status.phase === 'uncertain'
      ? {
          ...p,
          discussion: checkpoint(turn, {
            phase: 'watching',
            current: task.id,
            job: task.job,
            canceled: false,
          }),
        }
      : p
  }
  const restored = posts.map((p) => (p.discussion?.status.phase === 'uncertain' ? p : restore(p)))
  posts.forEach((p, i) => {
    if (p.discussion?.status.phase === 'uncertain') restored[i] = restore(p)
  })
  return { posts: restored, state }
}

export function replyPost(turn: DiscussionTurn, task: Task): TeamPost {
  return {
    id: 'discussion-' + turn.root.id + '-' + task.job,
    created: Date.now(),
    repo: turn.root.repo,
    channel: turn.root.channel,
    parent: turn.root.parent ?? turn.root.id,
    author: speaker(turn).agent.name,
    body: response(task) || 'Turn ' + task.outcome + ' without a response.',
    task: task.id,
  }
}

export function saveTurn(
  posts: Topic[],
  turn: DiscussionTurn,
  progress: DiscussionCheckpoint | undefined,
  reply?: TeamPost,
) {
  const rows = posts.map((p) =>
    p.id === turn.root.id && p.repo === turn.root.repo && p.channel === turn.root.channel
      ? { ...p, discussion: progress }
      : p,
  )
  if (reply && !rows.some((p) => p.id === reply.id && p.repo === reply.repo)) rows.push(reply)
  return rows
}
