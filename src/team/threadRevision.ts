import { canRecheck, reviewState } from '../../shared/automaticReview.ts'
import { goalTransition, type Goal } from '../../shared/loops.ts'
import { reviewRevision } from '../../shared/reviewRevision.ts'
import type { Task } from '../tasks/types.ts'
import { transcriptFor } from './checkAttempts.ts'

export type ThreadNote = { goal: Goal; task: Task; text: string }
export type ThreadReview = { task: Task; send: (note: ThreadNote) => Promise<boolean> }

// Never overwrite a review draft, reuse a retired Reviewer or let chat
// bypass an approval gate. The review desk still handles edited decisions.
export function threadReviewer(goal: Goal, tasks: Task[]) {
  if (
    goal.factoryFlow !== 'automatic-v1' ||
    goal.repair ||
    goal.reviewBuilders ||
    !goalTransition(goal, 'request-changes')
  )
    return
  const last = goal.steps.at(-1)!
  const task = transcriptFor(goal, last, tasks)
  if (
    !task ||
    last.cycle !== goal.cycle ||
    goal.steps.slice(0, -1).some((s) => s.id === last.id || s.job === last.job)
  )
    return
  if (canRecheck(goal, task) || reviewState(goal, tasks).phase === 'visual') return task
}

export function threadRevision({ goal, task, text }: ThreadNote, tasks: Task[]) {
  const feedback = text.trim()
  if (!feedback || feedback.length > 3000 || threadReviewer(goal, tasks) !== task) return
  const patch = { feedback, decision: 'Changes requested' as const }
  const revision = reviewRevision(goal, { ...task, ...patch })
  if (revision.phase === 'ready') return { patch, request: revision.request }
}
