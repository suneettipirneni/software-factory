import type { BoardRooms } from './issueChannels'
import { mergeTriage } from '../../shared/issueTriage'
import type { Issue } from '../../shared/board'
import { silent } from './groupExchange'
import { isGroup } from './groupChat'
import { resolveFollowUp } from './pendingFollowUp'
import { attachMemory } from './memoryReceipt'
import { editPost, pendingReplies } from './replyStatus'
import { replyQueue, type PendingReply } from './channelReply'
import { ciPost, type CiBrief } from './ciDiscussion'
import { githubPost, type GitHubBrief } from './githubDiscussion'
import { branchPost, type BranchBrief } from './branchDiscussion'
import { sessionCode } from '../../shared/sessionCode.ts'
import { useDrafts } from './useDrafts'
import { useSteeringReceipts } from '../transcript/useSteering'
import {
  liveDiscussion,
  matchesAssignment,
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
import { persist, stored, flushWrites, waitForPendingWrites } from '../workspace/storage'
import { PendingSession, type useTasks } from '../tasks/useTasks'

export function useTeam(store: ReturnType<typeof useTasks>) {
  useSteeringReceipts(store.tasks)
  const drafts = useDrafts()
  const [initial] = useState(() => recoverDiscussion(stored<TeamPost[]>('team', []), store.tasks))
  const [boardRooms, setBoardRooms] = useState<BoardRooms>()
  const [posts, set] = useState<TeamPost[]>(initial.posts)
  const [state, update] = useState<DiscussionState>(initial.state)
  // Async admissions and clicks can race ahead of the next render.
  const active = useRef(state)
  const guided = useRef<DiscussionTurn | undefined>(undefined)
  // A response can disappear after the runner starts. Keep the original
  // session number, prompt and dispatch ID together until acknowledged.
  const receipts = useRef(new Map<string, PendingSession>())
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
  const pinWrites = useRef(new Set<string>())
  const [pendingPins, setPendingPins] = useState(() => new Set<string>())
  function pinKey(post: TeamPost) {
    return JSON.stringify([post.repo, post.id])
  }
  function change(post: TeamPost, patch: Parameters<typeof editPost>[2]) {
    const pin = patch.pinned === undefined ? undefined : pinKey(post)
    if (pin && pinWrites.current.has(pin)) return
    const updated = editPost(latest.current, post, patch)
    if (updated === latest.current) return
    save(updated)
    if (pin) {
      pinWrites.current.add(pin)
      setPendingPins(new Set(pinWrites.current))
      // Wait for the existing journal attempt. Save recovery owns failures.
      void waitForPendingWrites().then(() => {
        pinWrites.current.delete(pin)
        setPendingPins(new Set(pinWrites.current))
      })
    }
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
    const retry = turn.attempt && receipts.current.get(turn.attempt)
    try {
      // Save the same quote a manual reply would have carried. This lets a
      // subsequent question follow the exchange, even after a restart.
      if (turn.after && !retry) {
        const resolved = resolveFollowUp(turn, latest.current, store.tasks)
        const matches = latest.current.filter(
          (p) => p.repo === turn.root.repo && p.id === turn.root.id,
        )
        const row = matches[0]
        if (
          matches.length !== 1 ||
          row.discussion?.attempt !== turn.attempt ||
          row.body !== turn.root.body ||
          row.parent !== turn.root.parent ||
          row.channel !== turn.root.channel
        )
          throw Error('The queued question changed. Reopen the thread before sending.')
        save(
          latest.current.map((p) =>
            p === row
              ? {
                  ...p,
                  quoted: resolved.root.quoted,
                  contextIds: resolved.thread?.messages.map((m) => m.id),
                }
              : p,
          ),
        )
      }
      // Journal the intent and previous reply before spending another turn.
      await flushWrites()
      const now = active.current
      if (now.phase === 'canceling-start' && now.turn === turn) {
        send({ type: 'rejected', turn, message: 'Canceled before launch.' })
        return
      }
      if (now.phase !== 'starting' || now.turn !== turn) return
      const task = retry
        ? await retry.retry()
        : await store.create(
            turnRequest(
              resolveFollowUp(turn, latest.current, store.tasks),
              latest.current,
              store.tasks,
            ),
            true,
          )
      if (turn.attempt) receipts.current.delete(turn.attempt)
      send({ type: 'admitted', turn, task })
    } catch (error) {
      if (error instanceof PendingSession && turn.attempt) receipts.current.set(turn.attempt, error)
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
    if (
      next.phase === 'starting' &&
      !(event.type === 'resume' && event.turn.attempt && receipts.current.has(event.turn.attempt))
    ) {
      next = { ...next, turn: { ...next.turn, attempt: crypto.randomUUID() } }
    }
    const { turn } = next
    const observed =
      event.type === 'observed' &&
      'job' in prior &&
      prior.job === event.task.job &&
      ((prior.turn.limit !== null && !isGroup(prior.turn)) ||
        matchesAssignment(prior.turn, event.task))
        ? event.task
        : undefined
    const reply =
      !(next.phase === 'finished' && next.quiet) &&
      observed &&
      'turn' in prior &&
      !(
        isGroup(prior.turn) &&
        prior.turn.turns > 0 &&
        observed.outcome === 'completed' &&
        silent(
          response(observed) ?? '',
          latest.current.findLast(
            (p) =>
              p.parent === prior.turn.root.id &&
              p.repo === prior.turn.root.repo &&
              p.id.startsWith('discussion-' + prior.turn.root.id + '-'),
          )?.body,
        )
      )
        ? replyPost(prior.turn, observed, next.phase === 'finished' && !next.reason)
        : undefined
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
          if (turn.limit === null || turn.turns + 1 < turn.limit)
            progress = checkpoint(nextTurn(turn, observed), { phase: 'paused' })
        } else {
          progress = checkpoint(
            turn,
            event.type === 'rejected' || (event.type === 'observed' && !observed)
              ? { phase: 'uncertain', requestId: receipts.current.get(turn.attempt)?.requestId }
              : { phase: 'paused' },
          )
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
    if (next.phase === 'finished' && next.quiet) return
    if ('message' in next) {
      // The inline receipt is actionable until confirmed. A permanent failure
      // post would contradict the answer when the original job is recovered.
      if (progress?.status.phase === 'uncertain' && progress.status.requestId) return
      if (
        next.phase !== 'finished' ||
        next.reason === 'stalled' ||
        (!next.reason && turn.limit !== null && turn.limit !== 1 && !turn.askedIn)
      )
        note(turn.root, next.message)
      return
    }
    if (next.phase === 'starting') {
      if (event.type === 'start' && turn.team) {
        const order = turn.speakers
          .slice(0, turn.limit ?? undefined)
          .map((s) => s.agent.name)
          .join(' → ')
        if (turn.limit !== null)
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
    // Use the same scope, thread and receipt checks as the pending list.
    for (const item of pendingReplies(request.repo, latest.current, [request]).values()) {
      if (item.phase === 'queued' && item.request === request) return item.post
    }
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
      !existingThread(root, latest.current, root.repo, root.channel, plan.thread) ||
      (plan.limit !== 1 &&
        !(
          (plan.limit === 2 || plan.limit === null || isGroup({ ...plan, root, turns: 0 })) &&
          plan.askedIn === root.channel
        )) ||
      (plan.askedIn !== root.channel && !root.channel.startsWith('@')) ||
      (active.current.phase !== 'starting' && active.current.phase !== 'running') ||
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
      request: {
        id: root.id,
        repo: root.repo,
        channel: root.channel,
        body: root.body,
        attempt,
        thread: progress.thread,
      },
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
    const history = !plan.thread && plan.limit !== 1 ? current.context : undefined
    send({ type: 'start', root, plan: { ...plan, history } })
    return true
  }
  function resume(topic: TeamPost, project: string) {
    if (topic.repo !== project || !latest.current.includes(topic)) return
    const status = topic.discussion?.status
    if (status?.phase !== 'paused' && status?.phase !== 'uncertain') return
    if (status.phase === 'uncertain' && status.requestId && !liveDiscussion(active.current)) {
      const recovered = recoverDiscussion([topic], store.tasks)
      if (recovered.state.phase === 'reattached') {
        receipts.current.delete(topic.discussion!.attempt)
        active.current = recovered.state
        update(recovered.state)
        change(topic, { discussion: recovered.posts[0].discussion })
        return
      }
    }
    const turn = restoreTurn(topic)
    if (turn) send({ type: 'resume', turn })
  }
  function dismiss(topic: TeamPost) {
    const phase = topic.discussion?.status.phase
    if ((phase === 'paused' || phase === 'uncertain') && latest.current.includes(topic)) {
      if (topic.discussion) receipts.current.delete(topic.discussion.attempt)
      change(topic, { discussion: undefined })
    }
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
      (current.limit !== null && current.turns + 1 >= current.limit) ||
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
    guided.current = state.turn
    void drafts.acknowledge(draft)
  }
  function cancel() {
    if (live) send({ type: 'cancel', root: live.root })
  }
  useEffect(() => {
    if (state !== active.current || !('job' in state)) return
    const task = store.tasks.find((t) => t.id === state.current && t.repo === state.turn.root.repo)
    if (task) send({ type: 'observed', turn: state.turn, task, guided: guided.current })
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
    boardRooms,
    syncTriage(project: string, issues: Issue[]) {
      setBoardRooms({
        project,
        links: issues.flatMap(({ id, ticket }) => (ticket ? [{ id, ticket }] : [])),
      })
      const next = mergeTriage(latest.current, project, issues)
      if (next !== latest.current) save(next)
    },
    recordMemory(root: TeamPost, receipt: NonNullable<TeamPost['memoryReceipt']>) {
      const next = attachMemory(latest.current, root, receipt)
      if (next !== latest.current) save(next)
    },
    shareGitHub,
    shareCi,
    shareBranch,
    change,
    pinPending: (post: TeamPost) => pendingPins.size > 0 && pendingPins.has(pinKey(post)),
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
