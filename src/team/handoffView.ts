import type { Assignment } from '../goals/assignment.ts'
import type { Task } from '../tasks/types.ts'
import type { Step } from '../../shared/loops.ts'

type Source = { phase: 'initial' | 'unavailable' } | { phase: 'linked'; id: number }

// Re-evaluate from the current project snapshot every render. An old numeric
// session ID alone cannot establish the source of a discussion turn.
export function handoffSource(task: Task, assignment: Assignment, tasks: Task[]): Source {
  const h = task.handoff
  const unavailable = { phase: 'unavailable' } as const
  if (!h || task.side || task.source !== 'Codex') return unavailable
  if (task.goal) {
    if (!assignment) return unavailable
    if (assignment.origin.kind === 'start') return { phase: 'initial' }
    return assignment.previous ? { phase: 'linked', id: assignment.previous } : unavailable
  }
  if (h.turn === 1 && h.previous === undefined) return { phase: 'initial' }
  if (
    !h.discussion ||
    !h.attempt ||
    !h.previous ||
    h.previous === task.id ||
    h.turn < 2 ||
    (h.limit !== null && h.turn > h.limit)
  )
    return unavailable
  // Each discussion turn has its own attempt, including a resumed turn.
  const rows = tasks.filter((t) => t.id === h.previous)
  const previous = rows[0]
  const source = previous?.handoff
  if (
    rows.length !== 1 ||
    !source ||
    previous.id !== h.previous ||
    previous.repo !== task.repo ||
    previous.source !== 'Codex' ||
    previous.side ||
    previous.goal ||
    !previous.job ||
    previous.job === task.job ||
    previous.profile !== h.from ||
    source.discussion !== h.discussion ||
    !source.attempt ||
    source.attempt === h.attempt ||
    previous.outcome !== 'completed' ||
    previous.following ||
    previous.access !== 'read-only' ||
    source.turn !== h.turn - 1 ||
    source.limit !== h.limit ||
    source.channel !== h.channel ||
    source.topic !== h.topic
  )
    return unavailable
  return { phase: 'linked', id: previous.id }
}

export function stepEvidence(step: Step) {
  const counts: string[] = []
  const plan = step.role === 'Builder' ? step.milestones : undefined
  if (plan?.length)
    counts.push(
      plan.filter((m) => m.status === 'completed').length + '/' + plan.length + ' milestones',
    )
  else if (step.commands?.length)
    counts.push(step.commands.length + ' command' + (step.commands.length === 1 ? '' : 's'))
  // Historical red tests remain in the transcript and rerun tracker.
  // A handoff summarizes the work, not its intermediate command failures.
  if (!plan?.length && step.failed) counts.push(step.failed + ' failed')
  if (step.files?.length)
    counts.push(step.files.length + ' file' + (step.files.length === 1 ? '' : 's'))
  if (step.criteria?.length)
    counts.push(
      step.criteria.filter((c) => c.state === 'pass').length +
        '/' +
        step.criteria.length +
        (step.criteria.length === 1 ? ' criterion met' : ' criteria met'),
    )
  return counts.join(' · ')
}
