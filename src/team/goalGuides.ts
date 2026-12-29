import { goalPhase, type Goal, type GoalGuide } from '../../shared/loops.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import { standard } from '../../shared/pipelines.ts'
import type { Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'

export function nextRecipient(goal: Goal, index: number) {
  const step = goal.steps[index]
  const pipeline = goal.pipeline ?? standard
  const slot =
    step.slot ??
    (index === goal.steps.length - 1 ? goal.slot : undefined) ??
    pipeline.steps.findIndex((s) => s.role === step.role)
  const next = pipeline.steps[slot + 1]
  return next ? goal.pipeline?.steps[slot + 1]?.name || next.role : 'next cycle if needed'
}

export type GuideDisplay = { label: string; text: string; status: string; brief?: Task }

function delivery(
  goal: Goal,
  index: number,
  guide: GoalGuide,
  tasks: Task[],
): Pick<GuideDisplay, 'status' | 'brief'> {
  const next = goal.steps[index + 1]
  if (next) {
    const range = next.guidanceRange
    if (!range || guide.index < range[0] || guide.index >= range[1])
      return { status: 'Not included' }
    // The inspector selects by session number. A conflicting number or
    // job in recovered data must not route a receipt to another transcript.
    const matches = tasks.filter((t) => t.id === next.id || t.job === next.job)
    const task = matches.length === 1 ? matches[0] : undefined
    const brief =
      task &&
      task.job === next.job &&
      task.id === next.id &&
      task.source === 'Codex' &&
      task.goal === goal.id &&
      task.repo === goal.repo &&
      !task.side
        ? task
        : undefined
    return {
      status: 'In ' + sessionCode(next.id) + ' brief',
      brief,
    }
  }
  switch (goalPhase(goal)) {
    case 'working':
    case 'ready':
      return { status: 'Queued' }
    case 'approval':
      return { status: 'Awaiting approval' }
    case 'blocked':
    case 'recovering':
    case 'paused':
    case 'pausing':
      return { status: 'On hold' }
    case 'stopped':
    case 'exhausted':
    case 'review':
      return { status: 'No next turn' }
  }
}

export function goalGuides(
  goal: Goal,
  root: string | undefined,
  source: Goal['source'],
  seen: Set<string>,
  tasks: Task[],
): Update[] {
  const rows: Update[] = []
  for (const guide of goal.guides ?? []) {
    const parent = guide.thread === 'source' ? source?.root : root
    const channel = guide.thread === 'source' ? source?.channel : 'goals'
    const index = goal.steps.findIndex((s) => s.job === guide.job)
    const text = goal.feedback[guide.index]
    const id = 'guidance-' + goal.id + '-' + guide.index
    if (!channel || !parent || index < 0 || !text || seen.has(id)) continue
    seen.add(id)
    const next = goal.steps[index + 1]
    const recipient =
      next?.agent ||
      next?.role ||
      (guide.revision
        ? goal.proposal?.agent || goal.pipeline?.steps[goal.slot ?? 0]?.name || goal.next
        : nextRecipient(goal, index))
    const label =
      (guide.revision ? 'Revision after ' : 'Guidance after ') +
      sessionCode(goal.steps[index].id) +
      ' → ' +
      recipient.replace(/\s+/g, ' ')
    rows.push({
      id,
      parent,
      channel,
      repo: goal.repo,
      author: 'You',
      created: guide.created,
      locations: guide.locations,
      body: label + '\n\n' + text,
      guidance: { label, text, ...delivery(goal, index, guide, tasks) },
    })
  }
  return rows
}
