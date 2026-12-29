import { replyQueue, type PendingReply } from './channelReply'
import { ciPost, type CiBrief } from './ciDiscussion'
import { githubPost, type GitHubBrief } from './githubDiscussion'
import { branchPost, type BranchBrief } from './branchDiscussion'
import { sessionCode } from '../../shared/sessionCode.ts'
import { useDrafts } from './useDrafts'
import { useSteeringReceipts } from '../transcript/useSteering'
import {
  liveDiscussion,
  nextTurn,
  speaker,
  type Discussion,
  existingThread,
  response,
  turnRequest,
  transitionDiscussion,
  type DiscussionState,
  type DiscussionEvent,
  type DiscussionTurn,
  type Plan,
} from './discussion'
import { useState, useRef, useEffect } from 'react'
import { toast } from 'sonner'
import type { TeamDraft, TeamPost } from '../../shared/contracts'
import { stop } from '../tasks/codex'
import { checkpoint, recoverDiscussion, restoreTurn, replyPost, saveTurn } from './recovery'
import { persist, stored, flushWrites } from '../workspace/storage'
import type { useTasks } from '../tasks/useTasks'

export function useTeam(store: ReturnType<typeof useTasks>) {
  useSteeringReceipts(store.tasks)
  const drafts = useDrafts()
  const [initial] = useState(() => recoverDiscussion(stored<TeamPost[]>('team', []), store.tasks))
  const [posts, set] = useState<TeamPost[]>(initial.posts)
  const [state, update] = useState<DiscussionState>(initial.state)
  // Async admissions and clicks can race ahead of the next render.
  const active = useRef(state)
  const live = liveDiscussion(state)
  const [queued, renderQueue] = useState<PendingReply[]>([])
  const queue = useRef(queued)
  function move(event: Parameters<typeof replyQueue>[1]) {
    const next = replyQueue(queue.current, event)
    if (queue.current === next) return false
    queue.current = next
    renderQueue(next)
    return true
  }
  const latest = useRef(posts)
  function save(next: TeamPost[]) {
    latest.current = next
    set(next)
    persist('team', next)
  }
  function post(value: Omit<TeamPost, 'id' | 'created'>) {
    const row = { ...value, created: Date.now(), id: crypto.randomUUID() }
    save([...latest.current, row])
    return row
  }
  function shareGitHub(draft: GitHubBrief) {
    const row = githubPost(latest.current, draft)
    save([...latest.current, row])
    return row
  }
  function shareCi(draft: CiBrief) {
    const row = ciPost(latest.current, draft)
    save([...latest.current, row])
    return row
  }
  function shareBranch(draft: BranchBrief) {
    const row = branchPost(latest.current, draft)
    save([...latest.current, row])
    return row
  }
  function change(id: string, patch: Partial<TeamPost>) {
    save(latest.current.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }
  function note(root: TeamPost, body: string) {
    post({
      repo: root.repo,
      channel: root.channel,
      parent: root.parent ?? root.id,
      author: 'Factory',
      body,
    })
  }
  async function launch(turn: DiscussionTurn) {
    try {
      // Journal the intent and previous reply before spending another turn.
      await flushWrites()
      const now = active.current
      if (now.phase === 'canceling-start' && now.turn === turn) {
        send({ type: 'rejected', turn, message: 'Canceled before launch.' })
        return
      }
      if (now.phase !== 'starting' || now.turn !== turn) return
      const task = await store.create(turnRequest(turn, latest.current, store.tasks), true)
      send({ type: 'admitted', turn, task })
    } catch (error) {
      send({
        type: 'rejected',
        turn,
        message: error instanceof Error ? error.message : 'Codex is unavailable.',
      })
    }
  }
  function send(event: DiscussionEvent) {
    const prior = active.current
    let next = transitionDiscussion(prior, event)
    if (next === prior || next.phase === 'idle') return
    if (next.phase === 'starting') {
      next = { ...next, turn: { ...next.turn, attempt: crypto.randomUUID() } }
    }
    const { turn } = next
    const observed =
      event.type === 'observed' && 'job' in prior && prior.job === event.task.job
        ? event.task
        : undefined
    const reply = observed && 'turn' in prior ? replyPost(prior.turn, observed) : undefined
    let progress: TeamPost['discussion']
    try {
      if (next.phase === 'starting' || next.phase === 'canceling-start') {
        progress = checkpoint(turn, {
          phase: 'admitting',
          canceled: next.phase === 'canceling-start',
        })
      } else if ('job' in next) {
        progress = checkpoint(turn, {
          phase: 'watching',
          current: next.current,
          job: next.job,
          canceled: next.phase !== 'running',
        })
      } else if (next.phase !== 'finished' && turn.attempt) {
        if (observed?.outcome === 'completed' && response(observed) && next.phase === 'stopped') {
          if (turn.turns + 1 < turn.limit)
            progress = checkpoint(nextTurn(turn, observed), { phase: 'paused' })
        } else {
          progress = checkpoint(turn, {
            phase:
              event.type === 'rejected' || (event.type === 'observed' && !observed)
                ? 'uncertain'
                : 'paused',
          })
        }
      }
    } catch {
      next = {
        phase: 'failed',
        turn,
        message: 'Unable to save this discussion safely. Check the team and start again.',
      }
    }
    active.current = next
    update(next)
    save(saveTurn(latest.current, turn, progress, reply))
    if ('message' in next) {
      if (next.phase !== 'finished' || (turn.limit !== 1 && !turn.askedIn))
        note(turn.root, next.message)
      return
    }
    if (next.phase === 'starting') {
      if (event.type === 'start' && turn.team) {
        const order = turn.speakers
          .slice(0, turn.limit)
          .map((s) => s.agent.name)
          .join(' → ')
        note(turn.root, turn.team + ' · ' + turn.limit + ' read-only turns · ' + order)
      }
      void launch(turn)
    } else if (next.phase === 'stopping') {
      void stop(next.job).catch(() => send({ type: 'interrupt-failed', turn }))
    } else if (next.phase === 'interrupt-failed') {
      toast.error('Further handoffs stopped. Retry Stop or open ' + sessionCode(next.current) + '.')
    }
  }
  function queuedPost(request: PendingReply) {
    const rows = latest.current.filter((p) => p.id === request.id && p.repo === request.repo)
    const p = rows[0]
    if (
      rows.length === 1 &&
      p.channel === request.channel &&
      p.author === 'You' &&
      p.body === request.body &&
      !p.parent &&
      p.discussion?.attempt === request.attempt &&
      p.discussion.status.phase === 'paused'
    )
      return p
  }
  function cancelReply(request: PendingReply) {
    const p = queuedPost(request)
    if (move({ type: 'cancel', request }) && p)
      save(latest.current.map((row) => (row === p ? { ...row, discussion: undefined } : row)))
  }
  function channelSend(root: TeamPost, plan: Plan) {
    const running = liveDiscussion(active.current)
    if (!running) return discuss(root, plan)
    if (
      root.parent ||
      plan.limit !== 1 ||
      plan.askedIn !== root.channel ||
      root.repo !== running.root.repo
    )
      return false
    const next = transitionDiscussion({ phase: 'idle' }, { type: 'start', root, plan })
    if (next.phase !== 'starting') return false
    const attempt = crypto.randomUUID()
    const progress = checkpoint({ ...next.turn, attempt }, { phase: 'paused' })
    save(saveTurn(latest.current, next.turn, progress))
    return move({
      type: 'enqueue',
      request: { id: root.id, repo: root.repo, channel: root.channel, body: root.body, attempt },
    })
  }
  useEffect(() => {
    if (state !== active.current || !queued.length || liveDiscussion(state)) return
    // Failure, cancellation and an uncertain launch all require manual resume.
    if (state.phase !== 'finished') {
      move({ type: 'pause' })
      return
    }
    const request = queued[0]
    const p = queuedPost(request)
    const turn = p && restoreTurn(p)
    if (!turn) {
      move({ type: 'pause' })
      return
    }
    if (move({ type: 'take', request })) send({ type: 'resume', turn })
  }, [state, queued])
  function discuss(root: TeamPost, plan: Plan, expected?: string) {
    const current = existingThread(root, latest.current, root.repo, root.channel, plan.thread)
    if (
      !current ||
      (expected !== undefined && current.context !== expected) ||
      liveDiscussion(active.current)
    ) {
      toast.error('This thread changed. Review it again before starting.')
      return false
    }
    const history = !plan.thread && plan.limit > 1 ? current.context : undefined
    send({ type: 'start', root, plan: { ...plan, history } })
    return true
  }
  function resume(topic: TeamPost, project: string) {
    if (topic.repo !== project || !latest.current.includes(topic)) return
    const status = topic.discussion?.status
    if (status?.phase !== 'paused' && status?.phase !== 'uncertain') return
    const turn = restoreTurn(topic)
    if (turn) send({ type: 'resume', turn })
  }
  function dismiss(topic: TeamPost) {
    const phase = topic.discussion?.status.phase
    if ((phase === 'paused' || phase === 'uncertain') && latest.current.includes(topic))
      change(topic.id, { discussion: undefined })
  }
  function guide(expected: Discussion, draft: TeamDraft) {
    const state = active.current
    const current = liveDiscussion(state)
    const root = current?.root
    if (
      !current ||
      !root ||
      !current.attempt ||
      current.attempt !== expected.attempt ||
      current.turns !== expected.turns ||
      root !== expected.root ||
      (state.phase !== 'starting' && state.phase !== 'running') ||
      current.turns + 1 >= current.limit ||
      draft.repo !== root.repo ||
      draft.channel !== root.channel ||
      (draft.parent && draft.parent !== (root.parent ?? root.id)) ||
      !draft.body.trim()
    ) {
      toast.error('That turn has ended. Your draft is still here.')
      return
    }
    const prior = latest.current.filter(
      (p) => p.repo === draft.repo && p.guideAttempt === current.attempt,
    )
    if (prior.reduce((size, p) => size + p.body.length + 40, draft.body.trim().length) > 4000) {
      toast.error('Keep guidance for one turn within 4,000 characters.')
      return
    }
    if (!drafts.posting(draft)) return
    post({
      repo: root.repo,
      channel: root.channel,
      parent: root.parent ?? root.id,
      author: 'You',
      body: draft.body.trim(),
      locations: draft.locations,
      guideFor: root.id,
      guideAttempt: current.attempt,
      guideRecipient: speaker(current, 1).agent.name,
    })
    void drafts.acknowledge(draft)
  }
  function cancel() {
    if (live) send({ type: 'cancel', root: live.root })
  }
  useEffect(() => {
    if (state !== active.current || !('job' in state)) return
    const task = store.tasks.find((t) => t.id === state.current && t.repo === state.turn.root.repo)
    if (task) send({ type: 'observed', turn: state.turn, task })
  }, [store.tasks, state])
  const current = live?.job
    ? store.tasks.find(
        (t) => t.id === live.current && t.repo === live.root.repo && t.job === live.job,
      )
    : undefined
  return {
    ...drafts,
    posts,
    post,
    shareGitHub,
    shareCi,
    shareBranch,
    change,
    discuss,
    channelSend,
    queued,
    cancelReply,
    guide,
    canGuide: state.phase === 'starting' || state.phase === 'running',
    retryStop: state.phase === 'interrupt-failed',
    resume,
    dismiss,
    cancel,
    live,
    current,
    stream: current ? response(current) : undefined,
  }
}
export type TeamState = ReturnType<typeof useTeam>
