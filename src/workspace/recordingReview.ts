import type { Goal } from '../../shared/loops.ts'
import type { Task } from '../tasks/types.ts'
import { transcriptFor } from '../team/checkAttempts.ts'

export type ReviewTarget = { repo: string; goal: string; job: string; source: number }
export type RecordingReview = {
  project: string
  goals: Goal[]
  tasks: Task[]
  open: (task: Task) => void
}

export function reviewDestinations({ project, goals, tasks }: Omit<RecordingReview, 'open'>) {
  return goals.flatMap((goal, index) => {
    const final = goal.steps.at(-1)
    if (
      goal.repo !== project ||
      !goal.visualReview ||
      goal.status !== 'review' ||
      final?.role !== 'Reviewer' ||
      final.cycle !== goal.cycle ||
      final.outcome !== 'completed' ||
      !final.job ||
      goals.some(
        (g, i) => i !== index && (g.id === goal.id || g.steps.some((s) => s.job === final.job)),
      ) ||
      goal.steps.some(
        (s, i) => i !== goal.steps.length - 1 && (s.id === final.id || s.job === final.job),
      )
    )
      return []
    const task = transcriptFor(goal, final, tasks)
    if (
      !task ||
      task.decision ||
      task.following ||
      task.stage !== 'Review' ||
      task.outcome !== 'completed'
    )
      return []
    const target = { repo: project, goal: goal.id, job: final.job, source: final.id }
    return [
      {
        target,
        task,
        title: goal.title,
        cycle: goal.cycle,
        key: JSON.stringify([project, goal.id, goal.cycle, final.job, final.id]),
      },
    ]
  })
}

export type Attachment =
  | { phase: 'idle' }
  | { phase: 'choosing' }
  | { phase: 'sending'; key: string; attempt: number }
  | { phase: 'failed'; key: string; message: string }
  | { phase: 'saved'; key: string }

type Event =
  | { type: 'choose' | 'cancel' }
  | { type: 'send'; key: string; attempt: number }
  | { type: 'saved'; attempt: number }
  | { type: 'fail'; attempt: number; message: string }

export function attachmentTransition(state: Attachment, event: Event): Attachment {
  if (event.type === 'cancel' && state.phase !== 'saved') return { phase: 'idle' }
  if (state.phase === 'idle' && event.type === 'choose') return { phase: 'choosing' }
  if (
    event.type === 'send' &&
    (state.phase === 'choosing' || (state.phase === 'failed' && state.key === event.key))
  )
    return { phase: 'sending', key: event.key, attempt: event.attempt }
  if (state.phase === 'sending' && 'attempt' in event && state.attempt === event.attempt) {
    if (event.type === 'saved') return { phase: 'saved', key: state.key }
    if (event.type === 'fail') return { phase: 'failed', key: state.key, message: event.message }
  }
  return state
}
