import { cycleSuffix } from '../../shared/cycleLimit.ts'
import { stallLabel, teamGoalNote } from './retryTrace.ts'
import { canGuide } from '../transcript/steeringDelivery.ts'
import { activeReview } from './builderMessages.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import { reviewHint } from '../transcript/delivery.ts'
import { blockers } from '../../shared/deliveries.ts'
import { goalPhase, goalTransition, type Goal } from '../../shared/loops.ts'
import type { Task } from '../tasks/types.ts'
import type { ComparisonRequest } from './comparisonThreads.ts'
import type { Update } from './feed.ts'

const rank = { Urgent: 0, High: 1, Normal: 2, Low: 3 }
export const categories = [
  'All types',
  'Decision',
  'Failure',
  'Blocker',
  'Friction',
  'Discussion',
] as const
type Reason = {
  kind: Exclude<(typeof categories)[number], 'All types'>
  priority: keyof typeof rank
  reason: string
}
export type Attention = Reason & { post: Update }
export type Item = { post: Update; action?: Attention; comparison?: ComparisonRequest }

function friction(f: NonNullable<Update['finding']>): Reason | undefined {
  if (f.status === 'Resolved') return
  const priority = f.priority
  const kind = 'Friction'
  switch (f.progress) {
    case 'queued':
    case 'active':
      return
    case 'unavailable':
      return { kind, priority, reason: 'Replace the missing follow-up' }
    case 'finished':
      return { kind, priority, reason: 'Verify the fix and resolve the finding' }
    case 'review':
      return { kind, priority, reason: 'Review the proposed fix' }
    case 'failed':
    case 'interrupted':
    case 'stopped':
      return { kind, priority, reason: 'Follow-up ' + f.progress + ' · Inspect the run' }
    default:
      return {
        kind,
        priority,
        reason: f.owner
          ? 'Check the plan with ' + f.owner
          : 'Triage the finding and assign a follow-up',
      }
  }
}
function review(task: Task): Reason {
  const kind = 'Decision'
  const threads = task.comments?.filter((c) => !c.resolved).length
  const checks = task.acceptance?.filter((c) => !c.done).length
  if (task.decision === 'Changes requested')
    return { kind, priority: 'High', reason: 'Address the requested changes' }
  if (threads)
    return {
      kind,
      priority: 'High',
      reason: 'Resolve ' + threads + ' open review ' + (threads === 1 ? 'thread' : 'threads'),
    }
  if (checks)
    return {
      kind,
      priority: 'Normal',
      reason: 'Verify ' + checks + ' remaining ' + (checks === 1 ? 'check' : 'checks'),
    }
  return { kind, priority: 'Normal', reason: reviewHint(task) }
}
function delivery(task: Task, tasks: Task[], goal?: Goal): Reason | undefined {
  if (task.decision === 'Approved' || task.decision === 'Requeued') return
  if (task.goal) {
    const current = goal?.steps.at(-1)
    if (!goal || !current || task.id !== current.id || task.job !== current.job) return
    switch (goalPhase(goal)) {
      case 'stopped':
      case 'working':
      case 'ready':
      case 'recovering':
      case 'pausing':
        return
      case 'approval':
        return
      case 'paused':
        if (goalTransition(goal, 'retry-stall'))
          return {
            kind: 'Blocker',
            priority: 'High',
            reason:
              stallLabel(goal) +
              ' · Guide cycle ' +
              (goal.cycle + 1) +
              cycleSuffix(goal.budget) +
              ' in the thread',
          }
        return {
          kind: 'Decision',
          priority: 'Normal',
          reason: 'Choose whether to resume the paused goal',
        }
      case 'blocked':
        return {
          kind: 'Blocker',
          priority: 'High',
          reason: 'Unblock the goal' + (teamGoalNote(goal) ? ' · ' + teamGoalNote(goal) : ''),
        }
      case 'exhausted':
        return {
          kind: 'Blocker',
          priority: 'High',
          reason: goalTransition(goal, 'extend-cycle')
            ? 'Cycle limit reached · Review the failure or guide one more cycle'
            : 'Turn budget exhausted · Review the last attempt',
        }
      case 'review':
        return task.stage === 'Done' ? undefined : review(task)
    }
  }
  if (task.stage === 'Done' || task.following || task.outcome === 'running') return
  if (task.stage === 'Queued' || task.stage === 'Review') {
    const waiting = blockers(task, tasks)
    if (waiting.length)
      return {
        kind: 'Blocker',
        priority: 'High',
        reason: 'Obtain approval for ' + waiting.map((id) => sessionCode(id)).join(', '),
      }
    if (task.stage === 'Queued') return
  }
  if (task.outcome === 'failed' || task.outcome === 'interrupted' || task.outcome === 'stopped') {
    return {
      kind: 'Failure',
      priority: task.outcome === 'stopped' ? 'Normal' : 'High',
      reason:
        'Run ' +
        task.outcome +
        ' · ' +
        (task.failureNote || 'Inspect commands and decide whether to retry'),
    }
  }
  if (task.stage === 'Review') return review(task)
}

// Recompute from current records. Read receipts never settle work, and a stale
// pipeline step must never take over when the current job hasn't arrived yet.
export function attentionQueue(
  repo: string,
  rows: Update[],
  tasks: Task[],
  goals: Goal[],
  now = Date.now(),
) {
  const scoped = tasks.filter((t) => t.repo === repo && !t.side)
  const current = new Map(scoped.map((t) => [t.id, t]))
  const replaced = new Set(scoped.map((t) => t.replaces).filter((id) => id !== undefined))
  const pipelines = new Map(goals.filter((g) => g.repo === repo).map((g) => [g.id, g]))
  const actions = new Map<string, Attention>()
  for (const post of rows) {
    if (post.repo !== repo) continue
    const t = post.work
    let reason: Reason | undefined
    let key = 'post:' + post.id
    if (post.builder) {
      if (
        post.builder.phase !== 'approval' ||
        !activeReview(post, pipelines.get(post.builder.goal))
      )
        continue
      key = 'goal:' + post.builder.goal
      reason = {
        kind: 'Decision',
        priority: 'High',
        reason: 'Review handoff · ' + post.builder.access,
      }
    } else if (post.reply?.type === 'note') {
      const { update, state } = post.reply
      if (state !== 'current' || post.reply.answeredBy || update.kind !== 'blocker') continue
      const task = current.get(update.source)
      if (
        !task ||
        task.job !== update.job ||
        !task.following ||
        task.stage === 'Done' ||
        (task.outcome && task.outcome !== 'running') ||
        replaced.has(task.id) ||
        (task.snooze ?? 0) > now
      )
        continue
      if (task.goal) {
        const goal = pipelines.get(task.goal)
        const step = goal?.steps.at(-1)
        if (goal?.status !== 'running' || step?.job !== task.job || step?.id !== task.id) continue
      }
      key = task.goal ? 'goal:' + task.goal : 'task:' + task.id
      reason = {
        kind: 'Blocker',
        priority: 'High',
        reason:
          canGuide(task) && !task.paused
            ? 'Agent needs input · Reply to blocker'
            : 'Agent needs input · Open the transcript',
      }
    } else if (post.finding) reason = friction(post.finding)
    else if (t) {
      if (
        t.repo !== repo ||
        t.side ||
        replaced.has(t.id) ||
        current.get(t.id) !== t ||
        (t.snooze ?? 0) > now
      )
        continue
      key = t.goal ? 'goal:' + t.goal : 'task:' + t.id
      reason = delivery(t, scoped, t.goal ? pipelines.get(t.goal) : undefined)
    } else if (post.discussion?.repo === repo) {
      const phase = post.discussion.status.phase
      if (phase === 'uncertain')
        reason = {
          kind: 'Discussion',
          priority: 'High',
          reason: 'Check Sessions before retrying this turn',
        }
      if (phase === 'paused')
        reason = {
          kind: 'Discussion',
          priority: 'Normal',
          reason: 'Resume or dismiss the paused discussion',
        }
    }
    if (reason) actions.set(key, { post, ...reason })
  }
  return [...actions.values()].sort(
    (a, b) =>
      rank[a.priority] - rank[b.priority] ||
      b.post.created - a.post.created ||
      a.post.id.localeCompare(b.post.id),
  )
}

export function filterQueue(items: Item[], query: string, category: string) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(({ post: p, action, comparison }) => {
    if (category !== 'All types' && category !== action?.kind) return false
    if (!terms.length) return true
    const text = [
      p.author,
      '#' + p.channel,
      p.body,
      p.work?.title,
      comparison?.title,
      p.task !== undefined ? sessionCode(p.task) : '',
      p.finding?.owner,
      p.phase,
      p.reply?.type === 'note' ? p.reply.update.kind : undefined,
      action?.kind,
      action?.reason,
      action?.priority,
    ]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}
