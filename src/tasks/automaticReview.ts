import { verifiedEvidence } from '../../shared/automaticReview.ts'
import type { Goal } from '../../shared/loops.ts'
import type { Task } from './types.ts'

export function reviewState(goal: Goal, tasks: Task[]) {
  const step = goal.steps.at(-1)
  if (goal.factoryFlow !== 'automatic-v1' || goal.status !== 'review' || !step)
    return { phase: 'waiting' } as const
  const rows = tasks.filter((t) => t.id === step.id || t.job === step.job)
  const task = rows[0]
  if (!task || task.following) return { phase: 'waiting' } as const
  if (task.reviewAutomation === 'approved' && task.decision === 'Approved')
    return { phase: 'recorded' } as const
  const receipt = verifiedEvidence(goal)
  if (
    rows.length !== 1 ||
    task.repo !== goal.repo ||
    task.goal !== goal.id ||
    task.id !== step.id ||
    task.job !== step.job ||
    task.source !== 'Codex' ||
    task.stage !== 'Review' ||
    task.outcome !== 'completed' ||
    task.base !== 1 ||
    task.goalRole !== 'Reviewer' ||
    task.visualDecision ||
    task.reviewAutomation ||
    task.feedback ||
    task.comments?.length ||
    task.evidence ||
    task.decision ||
    task.failureNote ||
    task.requires?.length ||
    !receipt ||
    task.acceptance?.length !== receipt.acceptance.length ||
    task.acceptance.some((c, i) => c.done || c.post || c.text !== receipt.acceptance[i].text)
  )
    return { phase: 'manual' } as const
  if (goal.visualReview) return { phase: 'visual', task, receipt } as const
  return {
    phase: 'ready',
    task,
    receipt: { reviewAutomation: 'approved' as const, ...receipt },
  } as const
}
