import { stepEvidence } from '../team/handoffView.ts'
import type { Goal, Step } from '../../shared/loops.ts'
import { reviewHeading } from '../../shared/reviewRevision.ts'
import { acceptanceChecks } from '../../shared/rechecks.ts'
import { transcriptFor } from '../team/checkAttempts.ts'
import type { Task } from '../tasks/types.ts'

type Origin =
  | { kind: 'start' | 'agent'; from: string }
  | { kind: 'restart'; from: 'You' }
  | { kind: 'answer' | 'retry' | 'revision' | 'extension'; from: 'You'; text: string }

export const directionLabel = {
  restart: 'Retried by you',
  answer: 'Your decision',
  retry: 'Your retry instructions',
  extension: 'Your instructions for the extra cycle',
  revision: 'Your requested changes',
}

// Only the first assignment after an explicit intervention changes sender.
// Ordinary guidance can remain in many briefs without taking over the chain.
export function assignmentOrigin(goal: Goal, index: number): Origin {
  const previous = goal.steps[index - 1]
  if (!previous) return { kind: 'start', from: 'You' }
  const fallback: Origin = { kind: 'agent', from: previous.agent || previous.role }
  const step = goal.steps[index]
  if (
    previous.cancellation === 'cancelled' &&
    previous.outcome === 'stopped' &&
    step &&
    previous.slot !== undefined &&
    step.slot === previous.slot &&
    previous.role === step.role &&
    previous.cycle === step.cycle &&
    !goal.steps.some((s, i) => i !== index - 1 && (s.job === previous.job || s.id === previous.id))
  ) {
    return { kind: 'restart', from: 'You' }
  }
  if (previous.job === goal.verificationRetry?.job && step?.slot === 2)
    return { kind: 'restart', from: 'You' }
  const events = goal.guides?.filter(
    (g) => g.job === previous.job && (g.retry || g.revision || g.blockerId),
  )
  if (!step || events?.length !== 1) return fallback
  const [guide] = events
  if (
    !guide.receipt ||
    goal.guides?.some(
      (g) => g !== guide && (g.receipt === guide.receipt || g.index === guide.index),
    ) ||
    goal.steps.some(
      (s, i) => i !== index - 1 && (s.id === previous.id || s.job === previous.job),
    ) ||
    [guide.retry, guide.revision, guide.blockerId].filter(Boolean).length !== 1
  )
    return fallback
  const text = goal.feedback[guide.index]
  if (!text) return fallback
  if (guide.blockerId) {
    if (
      previous.blockerId !== guide.blockerId ||
      step.answerReceipt !== guide.receipt ||
      step.cycle !== previous.cycle ||
      step.role !== previous.role
    )
      return fallback
    return { kind: 'answer', from: 'You', text }
  }
  if (step.directionReceipt !== guide.receipt || step.cycle !== previous.cycle + 1) return fallback
  if (guide.revision) {
    const heading = reviewHeading(previous.id, previous.cycle)
    if (previous.role !== 'Reviewer' || !text.startsWith(heading)) return fallback
    return { kind: 'revision', from: 'You', text: text.slice(heading.length) }
  }
  const range = step.guidanceRange
  if (!range || guide.index < range[0] || guide.index >= range[1]) return fallback
  if (guide.extensionFrom !== undefined && guide.extensionFrom !== previous.cycle) return fallback
  return { kind: guide.extensionFrom ? 'extension' : 'retry', from: 'You', text }
}

export function assignmentFor(task: Task, goals: Goal[], tasks: Task[]) {
  if (!task.goal || !task.job || task.side || task.source !== 'Codex') return
  const matches = goals.filter((g) => g.repo === task.repo && g.id === task.goal)
  if (matches.length !== 1) return
  const [goal] = matches
  const turns = goal.steps.filter((s) => s.id === task.id || s.job === task.job)
  const step: Step = turns[0]
  if (
    turns.length !== 1 ||
    step.cycle > goal.cycle ||
    transcriptFor(goal, step, tasks) !== task ||
    task.entries[0]?.kind !== 'user' ||
    task.entries[0].text !== step.prompt
  )
    return
  const index = goal.steps.indexOf(step)
  const previous = goal.steps[index - 1]
  const next = goal.steps[index + 1]
  const nextTask = next && transcriptFor(goal, next, tasks)
  return {
    next: next && { name: next.agent || next.role, id: nextTask?.id },
    origin: assignmentOrigin(goal, index),
    evidence: previous ? stepEvidence(previous) : '',
    previous: previous && transcriptFor(goal, previous, tasks)?.id,
    duty: step.duty,
    originalChecks: goal.checks,
    objective: goal.instructions,
    checks: acceptanceChecks(goal, step.cycle, index).length,
    role: step.role,
    cycle: step.cycle,
    unlimited: goal.budget === null,
  }
}

export type Assignment = ReturnType<typeof assignmentFor>
