import { goalPhase, goalTransition, type Goal } from '../../shared/loops.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import type { Update } from './feed.ts'

export type BuilderMessage =
  | { phase: 'thread'; goal: string }
  | {
      phase: 'approval' | 'approved' | 'revised' | 'rejected'
      goal: string
      proposal: string
      access: string
      handoff: string
      cycle: number
    }

export function pendingBuilder(goal: Goal) {
  const proposal = goal.proposal
  if (
    !proposal ||
    goalPhase(goal) !== 'approval' ||
    !goalTransition(goal, 'approve') ||
    goal.decisions?.some((d) => d.proposal === proposal.id)
  )
    return
  return proposal
}

// The first Builder can need consent before a session ID exists. Retain
// that same thread through revisions, rejection and eventual admission.
export function goalThread(goal: Goal) {
  const first = goal.steps[0]
  if (first && first.role !== 'Builder') return first.job
  if (goal.reviewBuilders || goal.proposal || goal.decisions?.length)
    return 'builder-thread-' + goal.id
  return first?.job
}

export function activeReview(post: Update, goal?: Goal) {
  const message = post.builder
  if (
    !goal ||
    goal.repo !== post.repo ||
    message?.phase !== 'approval' ||
    message.goal !== goal.id ||
    post.channel !== 'goals' ||
    post.parent !== goalThread(goal) ||
    pendingBuilder(goal)?.id !== message.proposal
  )
    return
  return goal
}

const labels = {
  approval: 'Builder approval',
  approved: 'Builder approved',
  revised: 'Builder instructions revised',
  rejected: 'Builder rejected',
}
export function builderMessages(goal: Goal, hasRoot: boolean) {
  const rows: Update[] = []
  const root = goalThread(goal)
  const pending = pendingBuilder(goal)
  if (!root || (!pending && !goal.decisions?.length)) return rows
  const base = { repo: goal.repo, channel: 'goals', author: 'Factory' }
  if (!hasRoot)
    rows.push({
      ...base,
      id: root,
      created: goal.started,
      body: goal.title,
      goalState: goal.status,
      builder: { phase: 'thread', goal: goal.id },
    })
  const decided = new Set<string>()
  function append(message: Exclude<BuilderMessage, { phase: 'thread' }>, created: number) {
    const { phase, proposal, access, handoff, cycle } = message
    rows.push({
      ...base,
      id: 'builder-' + JSON.stringify([goal.id, proposal]),
      parent: root,
      created,
      builder: message,
      body:
        labels[phase] + ' · ' + goal.title + '\n' + handoff + ' · ' + access + ' · Cycle ' + cycle,
    })
  }
  for (const d of goal.decisions ?? []) {
    if (decided.has(d.proposal)) continue
    decided.add(d.proposal)
    const step = goal.steps.find((s) => s.job === d.job && s.role === 'Builder')
    append(
      {
        phase: d.action,
        goal: goal.id,
        proposal: d.proposal,
        access: goal.write ? 'Workspace write' : 'Read only',
        handoff: 'You → ' + d.agent + (step ? ' · ' + sessionCode(step.id) : ''),
        cycle: d.cycle,
      },
      d.at,
    )
  }
  if (pending) {
    const from =
      pending.from === undefined ? goal.steps.at(-1) : goal.steps.find((s) => s.id === pending.from)
    const sender = from
      ? (from.agent || from.role) + ' (' + sessionCode(from.id) + ')'
      : pending.from === undefined
        ? 'You'
        : sessionCode(pending.from)
    append(
      {
        phase: 'approval',
        goal: goal.id,
        proposal: pending.id,
        access: pending.access === 'workspace-write' ? 'Workspace write' : 'Read only',
        handoff: sender + ' → ' + pending.agent,
        cycle: pending.cycle,
      },
      pending.created,
    )
  }
  return rows
}
