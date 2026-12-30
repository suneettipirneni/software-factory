import { pendingRevision, reviewRevision } from '../../shared/reviewRevision.ts'
import { stallLabel } from './retryTrace.ts'
import { outputHold } from '../../shared/automaticReview.ts'
import { goalPhase, goalTransition, waitingQuestion, type Goal } from '../../shared/loops.ts'
import type { Attention } from './attention.ts'
import { activeReview, goalThread } from './builderMessages.ts'
import type { Update } from './feed.ts'

export type Waiting = {
  kind: 'revision' | 'answer' | 'approval' | 'resume' | 'extend' | 'review' | 'retry' | 'inspect'
  title: string
  detail: string
  post: Update
}

// Needs you owns snoozes, priority and replacement. This subset only links
// requests with a specific action on the original message.
export function waitingRequests(repo: string, rows: Update[], actions: Attention[], goals: Goal[]) {
  if (!actions.length) return []
  const posts = new Map<string, Update | null>()
  const jobs = new Map<string, Update | null>()
  const sessions = new Map<number, Update | null>()
  const projects = new Map<string, Goal | null>()
  for (const row of rows) {
    if (row.repo !== repo) continue
    posts.set(row.id, posts.has(row.id) ? null : row)
    if (row.work?.job) {
      const { id, job } = row.work
      jobs.set(job, jobs.has(job) ? null : row)
      sessions.set(id, sessions.has(id) ? null : row)
    }
  }
  for (const goal of goals)
    if (goal.repo === repo) projects.set(goal.id, projects.has(goal.id) ? null : goal)

  const waiting: Waiting[] = []
  for (const { post, kind, reason } of actions) {
    if (post.repo !== repo || posts.get(post.id) !== post) continue
    const root = posts.get(post.parent ?? post.id)
    if (!root || root.parent || root.channel !== post.channel) continue
    if (post.task !== undefined) {
      const owner = sessions.get(post.task)
      const task = owner?.work
      if (
        !owner ||
        !task?.job ||
        task.repo !== repo ||
        owner.task !== task.id ||
        jobs.get(task.job) !== owner ||
        posts.get(owner.id) !== owner ||
        owner.channel !== root.channel ||
        (owner.parent ?? owner.id) !== root.id
      )
        continue
      if (post.reply?.type === 'note' && post.reply.update.job !== task.job) continue
    }
    if (post.reply?.type === 'note') {
      const { update, state, answeredBy } = post.reply
      if (
        kind === 'Blocker' &&
        state === 'current' &&
        !answeredBy &&
        update.kind === 'blocker' &&
        post.id === 'team-update-' + update.id &&
        post.task === update.source &&
        update.repo === repo &&
        post.author === update.author &&
        post.body === update.body
      )
        waiting.push({ kind: 'answer', title: post.author, detail: post.body, post })
      continue
    }
    const id = post.builder?.goal ?? post.work?.goal
    const goal = id && projects.get(id)
    if (
      !goal ||
      post.channel !== 'goals' ||
      root.id !== goalThread(goal) ||
      (root.work?.goal ?? root.builder?.goal) !== goal.id
    )
      continue
    if (post.builder?.phase === 'approval' && activeReview(post, goal)) {
      waiting.push({
        kind: 'approval',
        title: goal.title,
        detail: post.builder.handoff + ' · ' + post.builder.access,
        post,
      })
      continue
    }
    const step = goal.steps.at(-1)
    const task = post.work
    if (!step || !task || step.job !== task.job || step.id !== task.id) continue
    // Only surface a terminal assignment once both the goal and its transcript agree.
    if (
      task.source === 'Codex' &&
      !task.side &&
      task.goal === goal.id &&
      task.id === post.task &&
      task.goalRole === step.role &&
      task.goalCycle === step.cycle &&
      !task.following &&
      task.stage === 'Review' &&
      !goal.steps.slice(0, -1).some((s) => s.id === step.id || s.job === step.job)
    ) {
      if (
        kind === 'Decision' &&
        task.decision === 'Changes requested' &&
        step.role === 'Reviewer' &&
        step.outcome === 'completed' &&
        task.outcome === 'completed'
      ) {
        const saved = pendingRevision(goal)
        if (saved || (step.cycle === goal.cycle && reviewRevision(goal, task).phase === 'ready')) {
          waiting.push({
            kind: 'revision',
            title: goal.title,
            detail: saved
              ? 'Resume saved cycle ' + saved.cycle
              : 'Review changes for cycle ' + (goal.cycle + 1),
            post,
          })
        }
        continue
      }
      if (step.cycle !== goal.cycle) continue
      if (
        kind === 'Decision' &&
        goalPhase(goal) === 'review' &&
        step.role === 'Reviewer' &&
        step.outcome === 'completed' &&
        task.outcome === 'completed' &&
        !task.decision
      ) {
        const hold = outputHold(goal)
        const detail = hold
          ? { checkout: 'Recheck Git checkout', files: 'Recheck Builder files' }[hold.target]
          : goal.visualReview
            ? 'Check visual proof'
            : reason
        waiting.push({
          kind: 'review',
          title: goal.title,
          detail,
          post,
        })
        continue
      }
      if (
        kind === 'Blocker' &&
        goalPhase(goal) === 'blocked' &&
        step.cancellation === 'cancelled' &&
        step.outcome === 'stopped' &&
        task.outcome === 'stopped' &&
        goalTransition(goal, 'resume')
      ) {
        const inspect = step.role === 'Builder' && goal.write
        waiting.push({
          kind: inspect ? 'inspect' : 'retry',
          title: goal.title,
          detail: inspect
            ? 'Check partial Builder edits in Goals'
            : 'Cancelled · ' + (step.agent || step.role),
          post,
        })
        continue
      }
    }
    if (kind !== 'Blocker') continue
    const question = waitingQuestion(goal)
    if (question) {
      const note = posts.get('team-update-' + question.id)
      if (
        note?.reply?.type !== 'note' ||
        note.reply.answeredBy ||
        note.reply.state !== 'current' ||
        note.parent !== root.id ||
        note.channel !== root.channel ||
        note.task !== step.id ||
        note.reply.update.job !== step.job ||
        note.reply.update.repo !== repo ||
        note.reply.update.source !== step.id ||
        note.reply.update.id !== question.id ||
        note.reply.update.kind !== 'blocker' ||
        note.author !== question.author ||
        note.body !== question.body
      )
        continue
      waiting.push({ kind: 'answer', title: question.author, detail: question.body, post: note })
    } else if (goalTransition(goal, 'retry-stall')) {
      waiting.push({
        kind: 'resume',
        title: goal.title,
        detail: stallLabel(goal) + ' · Guide cycle ' + (goal.cycle + 1),
        post,
      })
    } else if (goalTransition(goal, 'extend-cycle')) {
      waiting.push({
        kind: 'extend',
        title: goal.title,
        detail: 'Cycle limit · Review or add a cycle',
        post,
      })
    }
  }
  return waiting
}
