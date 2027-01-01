import { parseIntent } from '../../shared/intent.ts'
import { reviewAttempt, reviewNarrative, reviewTitle, validReview } from './checkAttempts.ts'
import { goalGuides, type GuideDisplay } from './goalGuides.ts'
import { currentSource } from '../goals/teamBrief.ts'
import { delegationMatches, type Delegation } from '../../shared/delegation.ts'
import { deliveryUpdate } from './deliveryUpdate.ts'
import { builderMessages, goalThread, type BuilderMessage } from './builderMessages.ts'
import { sessionReplies, type SessionReply } from './sessionReplies.ts'
import { followUp } from '../workspace/frictionState.ts'
import type { FrictionItem } from '../workspace/useNotices.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import { answerFor, type Goal } from '../../shared/loops.ts'
import type { Task } from '../tasks/types.ts'
import { taskName } from '../tasks/identity.ts'

export type Location = { channel: string; parent?: string; focus?: string; fix?: { id: string } }
export type Update = TeamPost & {
  reactions?: { agent?: string; author: string; body: string }[]
  entryIndex?: number
  sessionResult?: string
  reviewSummary?: { goal: string; label: string }
  guidance?: GuideDisplay
  delivery?: ReturnType<typeof deliveryUpdate>
  builder?: BuilderMessage
  reply?: SessionReply
  issue?: string
  finding?: ReturnType<typeof findingState>
  work?: Task
  phase?: WorkPhase | 'Open' | 'Resolved'
  goalState?: Goal['status']
}
type WorkPhase = 'Paused' | 'Queued' | 'Active' | 'Blocked' | 'Review' | 'Closed' | 'Handed off'

export function phase(task: Task, goal?: Goal): WorkPhase {
  if (goal && (goal.steps.at(-1)?.id !== task.id || goal.steps.at(-1)?.job !== task.job))
    return 'Handed off'
  if (goal?.status === 'paused' && goal.proposal) return 'Handed off'
  if (goal?.status === 'stopped' && goal.reviewBuilders) return 'Closed'
  if (task.stage === 'Done' && task.decision) return 'Closed'
  if (goal && ['blocked', 'exhausted', 'paused', 'stopped'].includes(goal.status)) return 'Blocked'
  if (task.outcome === 'paused') return 'Paused'
  if (task.following || goal?.status === 'running') return 'Active'
  if (task.outcome && ['interrupted', 'failed', 'stopped'].includes(task.outcome)) return 'Blocked'
  if (task.stage === 'Queued') return 'Queued'
  if (task.stage === 'Done') return 'Closed'
  return task.stage === 'Review' ? 'Review' : 'Active'
}

// Resolution belongs to the finding, independent of both sessions. Only a
// verified queued follow-up can put an unresolved finding in the queue.
function findingState(issue: FrictionItem, tasks: Task[]) {
  const link = followUp(issue, tasks)
  const fix = 'task' in link ? link.task : undefined
  const status = issue.done ? 'Resolved' : link.phase === 'queued' ? 'Queued' : 'Open'
  const progress =
    link.phase === 'active' &&
    fix &&
    !fix.following &&
    fix.outcome &&
    ['stopped', 'failed', 'interrupted'].includes(fix.outcome)
      ? fix.outcome
      : link.phase === 'active' && fix?.stage === 'Review' && !fix.following
        ? 'review'
        : link.phase
  return {
    status,
    priority: issue.priority ?? issue.notice?.priority ?? 'Normal',
    owner: issue.owner,
    fix,
    progress,
    resolution: issue.resolution?.trim() || undefined,
  } as const
}

type Route = { source: Delegation; session: Update; replies: Update[] }

function uniqueRows(rows: Update[]) {
  const index = new Map<string, Update | null>()
  for (const row of rows) index.set(row.id, index.has(row.id) ? null : row)
  return index
}

// Rows can arrive newest first after recovery. Resolve outward from verified
// sources, never from a child's claim that its parent belongs to a thread.
function routeDelegations(rows: Update[], routes: Route[], posts: TeamPost[]) {
  if (!routes.length) return
  const index = uniqueRows(rows)
  const saved = uniqueRows(posts)
  function ambiguous(row: Update) {
    const record = saved.get(row.id)
    if (record === undefined || record === row) return false
    // A legacy assignment is replaced by its own evolving session row.
    // It cannot vouch for a different session or shadow an ordinary post.
    return !record?.assignment || !row.work || !!row.work.delegation || record.task !== row.task
  }

  const owner = new Map<Update, Route>()
  for (const route of routes) {
    owner.set(route.session, route)
    for (const reply of route.replies) owner.set(reply, route)
  }
  const waiting = new Map<Route, Route[]>()
  const linked = new Set<Route>()
  for (const route of routes) {
    const { session, source } = route
    const root = index.get(source.root)
    const selected = index.get(source.selected)
    if (
      !root ||
      !selected ||
      root.parent !== undefined ||
      root.channel !== source.channel ||
      selected.channel !== source.channel ||
      (selected !== root && selected.parent !== root.id) ||
      session.parent !== root.id ||
      index.get(session.id) !== session ||
      ambiguous(root) ||
      ambiguous(selected)
    )
      continue
    const savedPair =
      saved.get(root.id) === root &&
      saved.get(selected.id) === selected &&
      !root.assignment &&
      !selected.assignment
    if ((source.kind === 'post') !== savedPair) continue

    // A session's text streams. Static posts and individual journal messages
    // must still match the saved excerpt exactly.
    if (source.kind === 'activity' && selected.work) {
      if (
        selected.task !== source.task ||
        selected.author !== source.author ||
        selected.created !== source.created
      )
        continue
    } else if (!delegationMatches(source, root === selected ? [root] : [root, selected])) continue

    const parent = owner.get(selected)
    if (parent) {
      const children = waiting.get(parent) ?? []
      children.push(route)
      waiting.set(parent, children)
    } else linked.add(route)
  }
  // Iterating the growing set handles deep chains without recursion. Cycles
  // and chains with missing evidence never receive a verified starting point.
  for (const route of linked) {
    for (const child of waiting.get(route) ?? []) linked.add(child)
  }
  for (const route of routes) {
    if (linked.has(route)) continue
    route.session.parent = undefined
    for (const reply of route.replies) reply.parent = route.session.id
  }
}

// Keep the assignment as the thread anchor. Tokens never write to the
// channel journal. Replies stay attached to their first post across retries.
export function buildFeed(
  repo: string,
  posts: TeamPost[],
  tasks: Task[],
  goals: Goal[],
  issues: FrictionItem[] = [],
): Update[] {
  const scoped = posts.filter((p) => p.repo === repo)
  const rows: Update[] = []
  const routes: Route[] = []
  for (const i of issues) {
    if (!i.notice || i.repo !== repo || i.notice.repo !== repo || i.notice.source !== i.source)
      continue
    const finding = findingState(i, tasks)
    rows.push({
      id: 'friction-' + i.id,
      issue: i.id,
      repo,
      author: i.notice.reporter,
      channel: 'friction',
      created: i.notice.created,
      task: i.source,
      phase: finding.status,
      finding,
      body: i.body,
    })
  }
  const assigned = new Map<number, TeamPost>()
  for (const p of scoped) {
    if (p.assignment && p.task !== undefined) assigned.set(p.task, p)
    else rows.push(p)
  }
  const seen = new Set(scoped.map((p) => p.id))
  const byGoal = new Map<string, Task[]>()
  const projects = new Map(goals.filter((g) => g.repo === repo).map((g) => [g.id, g]))
  for (const task of tasks) {
    if (task.repo !== repo || task.side) continue
    // An independently saved legacy assignment can belong to another
    // window's task with the same number. The admitted source takes precedence.
    const origin = task.delegation
    const link = origin
      ? {
          channel: origin.repo === repo ? origin.channel : 'engineering',
          parent: origin.repo === repo ? origin.root : undefined,
          id: 'session-' + task.id,
          created: task.createdAt,
        }
      : assigned.get(task.id)
    if (!link && task.handoff && !task.goal) {
      const { channel, discussion } = task.handoff
      const topics = scoped.filter((p) => p.id === discussion && p.channel === channel)
      const topic = topics[0]
      if (
        topics.length === 1 &&
        discussion &&
        (!topic.parent || (topic.author === 'You' && topic.body === task.handoff.topic))
      )
        rows.push(...sessionReplies(task, channel, topic.parent ?? discussion, seen))
      continue
    }
    const dependency = task.source === 'Local' && task.stage === 'Queued' && task.requires?.length
    if (!link && !dependency && task.source !== 'Codex') continue
    const goal = task.goal ? projects.get(task.goal) : undefined
    if (goal?.source) {
      const assignments = byGoal.get(goal.id) ?? []
      assignments.push(task)
      byGoal.set(goal.id, assignments)
    }
    const root = goal && goalThread(goal)
    const parent = link?.parent ?? (root && root !== task.job ? root : undefined)
    const state = phase(task, goal)
    const last = task.entries.findLast((e, i) => i >= (task.base || 0) && e.kind === 'assistant')
    const heading = task.handoff
      ? 'From ' + task.handoff.from + ' · ' + task.handoff.topic
      : task.title
    const step = goal?.steps.find((s) => s.id === task.id && s.job === task.job)
    const report =
      goal &&
      step &&
      !task.following &&
      last &&
      step.summary &&
      task.goalRole === 'Reviewer' &&
      task.goalCycle === step.cycle &&
      step.summary.trim() === last.text.trim()
        ? validReview(goal, step)
        : undefined
    let reviewSummary: Update['reviewSummary']
    if (report && goal && step) {
      const attempt = reviewAttempt(goal, step)
      const title = reviewTitle(goal, step)
      const label =
        attempt === 'held' || attempt === 'superseded'
          ? title
          : title +
            ' · ' +
            report.filter((c) => c.state === 'pass').length +
            '/' +
            report.length +
            ' checks passed'
      reviewSummary = { goal: goal.id, label }
    }
    const plan =
      step?.planning === 'ready' && !task.following && last?.text.trim() === step.summary?.trim()
        ? parseIntent(step.summary)
        : undefined
    const detail =
      plan?.phase === 'ready'
        ? plan.intent.slice(0, 900)
        : report
          ? reviewNarrative(last?.text ?? '').slice(0, 900)
          : last?.text.trim().slice(0, 900)
    const id = link?.id ?? (task.goal && task.job ? task.job : 'session-' + task.id)
    const channel = link?.channel ?? (task.goal ? 'goals' : 'engineering')
    const saved = step?.teamUpdates?.filter((n) => n.author === (step.agent || step.role))
    const replies = sessionReplies(task, channel, parent ?? id, seen, saved)
    // Completed Codex turns publish a note or a result reply. Keep private
    // plans and partial output from interrupted turns out of the assignment.
    const standalone =
      task.source === 'Codex' && task.job && !task.goal && !task.handoff && task.outcome
    const current = replies.find((r) => r.reply?.type === 'note' && r.reply.state === 'current')
    const showReport =
      !standalone &&
      !task.following &&
      !last?.streaming &&
      !current &&
      detail &&
      detail !== heading.trim()
    const session: Update = {
      id,
      parent,
      repo,
      channel,
      created: link?.created ?? task.createdAt ?? task.startedAt ?? 0,
      author: taskName(task),
      task: task.id,
      work: task,
      phase: state,
      goalState: goal?.status,
      reviewSummary,
      body: heading + (showReport ? '\n\n' + detail : ''),
    }
    const answer = goal && step && answerFor(goal, step)
    if (goal && answer)
      for (const row of replies) {
        if (
          row.reply?.type === 'note' &&
          row.reply.update.id === answer.blockerId &&
          row.reply.update.job === answer.job
        )
          row.reply.answeredBy = 'guidance-' + goal.id + '-' + answer.index
      }
    rows.push(session, ...replies)
    if (origin) routes.push({ source: origin, session, replies })
    assigned.delete(task.id)
  }
  const roots = new Set(
    rows.filter((row) => row.channel === 'goals' && !row.parent).map((row) => row.id),
  )
  const notes = new Map<string, import('../../shared/teamUpdate.ts').TeamUpdate>()
  for (const post of rows) {
    const reply = post.reply
    if (reply?.type === 'note' && reply.state === 'current' && reply.update.repo === repo)
      notes.set(reply.update.job, reply.update)
  }
  for (const goal of projects.values()) {
    const root = goalThread(goal)
    if (root) rows.push(...builderMessages(goal, roots.has(root)))
    const source = currentSource(goal, scoped)
    rows.push(...goalGuides(goal, root, source, seen, tasks))
    if (source) {
      const delivery = deliveryUpdate(goal, byGoal.get(goal.id) ?? [], notes)
      rows.push({
        id: 'delivery-' + goal.id,
        repo,
        channel: source.channel,
        parent: source.root,
        author: 'Factory',
        created: goal.started,
        body: [goal.title, delivery.label, delivery.detail].join(' · '),
        delivery,
      })
    }
  }
  rows.push(...assigned.values())
  routeDelegations(rows, routes, scoped)
  return attachReactions(rows.sort((a, b) => a.created - b.created))
}

// Resolve only after routing. A journal replay can arrive before its parent,
// and a reaction never becomes an independent reply or inbox destination.
function attachReactions(rows: Update[]) {
  if (!rows.some((row) => row.reply?.type === 'note' && row.reply.update.replyTo)) return rows
  const index = uniqueRows(rows)
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (row.reply?.type !== 'note' || !row.reply.update.replyTo) return true
    const social = row.reply.state === 'conversation'
    const { update } = row.reply
    const target = index.get('team-update-' + update.replyTo)
    const root = row.parent && index.get(row.parent)
    if (
      !root ||
      root.parent ||
      root.channel !== row.channel ||
      target?.reply?.type !== 'note' ||
      target.reply.state === 'conversation' ||
      (target.reply.state === 'history' && !target.reply.archived) ||
      (social && target.reply.update.kind === 'blocker') ||
      target.parent !== row.parent ||
      target.channel !== row.channel ||
      target.task === row.task ||
      target.author === row.author ||
      target.created > row.created
    )
      return false
    if (!social) return true
    const key = JSON.stringify([target.id, row.author])
    if (seen.has(key)) return false
    seen.add(key)
    if (update.kind === 'social') return true
    ;(target.reactions ??= []).push({ author: row.author, body: row.body })
    return false
  })
}

export function threadOf(post: TeamPost): Location {
  return { channel: post.channel, parent: post.parent ?? post.id }
}
// Keep only the last acknowledged version of a finding. Reopening or reverting
// priority must count as a change even when the new values were seen before.
function findingIdentity(p: Update) {
  return JSON.stringify([p.repo, p.id, 'friction'])
}
export function markNotices(read: string[], items: Update[]) {
  const replaced = new Set(items.filter((p) => p.finding).map(findingIdentity))
  const retained = read.filter((key) => !replaced.has(key.split('\n', 1)[0]))
  return [...new Set([...retained, ...items.map(noticeKey)])].slice(-3000)
}
export function noticeKey(p: Update) {
  if (p.builder && p.builder.phase !== 'thread')
    return JSON.stringify([p.repo, p.id, p.builder.phase])
  if (p.finding) {
    const { priority, owner, fix, progress, resolution, status } = p.finding
    return (
      findingIdentity(p) +
      '\n' +
      JSON.stringify([status, priority, owner, fix?.id, fix?.job, progress, resolution])
    )
  }
  return JSON.stringify([p.repo, p.id, p.work?.job, p.phase, p.work?.decision, p.goalState])
}
export function notices(rows: Update[]) {
  return rows
    .filter((p) => {
      if (p.builder) return p.builder.phase === 'approval'
      // The session already contributes its own completion notice.
      if (p.reply?.type === 'result') return false
      if (p.reply?.type === 'note') {
        const { state, update } = p.reply
        return state !== 'conversation' && (!update.replyTo || update.kind === 'blocker')
      }
      if (p.issue) return true
      if (p.work) return p.phase !== 'Handed off'
      return p.author !== 'You' && p.author !== 'Factory'
    })
    .reverse()
}

// Inbox notices arrive newest first. Keep their identity and order for
// navigation, and let every channel badge share the same pass over the feed.
export function unreadByChannel(unread: Update[]) {
  const channels = new Map<string, Update[]>()
  for (const row of unread) {
    const entries = channels.get(row.channel)
    if (entries) entries.push(row)
    else channels.set(row.channel, [row])
  }
  return channels
}

export type Steering =
  | { state: 'idle' }
  | { state: 'sending'; job: string; text: string }
  | { state: 'rejected'; job: string; text: string }
type Event =
  { type: 'send'; job: string; text: string } | { type: 'reject' | 'accept'; job: string }
export function steer(s: Steering, e: Event): Steering {
  if (e.type === 'send')
    return s.state === 'sending' || !e.text.trim()
      ? s
      : { state: 'sending', job: e.job, text: e.text }
  if (s.state !== 'sending' || s.job !== e.job) return s
  return e.type === 'accept' ? { state: 'idle' } : { ...s, state: 'rejected' }
}
