import { goalTransition, pendingStep, type Goal, type GoalGuide } from '../../shared/loops.ts'
import { guidePromotion, remainingTeamChecks } from '../../shared/rechecks.ts'

export function promotionOffer(goal: Goal, guide: GoalGuide, text: string) {
  const step = pendingStep(goal)
  if (
    !step ||
    !goalTransition(goal, 'guide') ||
    guidePromotion(goal, guide.receipt, guide.thread, text).phase !== 'eligible'
  )
    return
  const from =
    guide.thread === 'source' && goal.source
      ? { repo: goal.repo, channel: goal.source.channel, root: goal.source.root }
      : undefined
  if (guide.thread === 'source' && !from) return
  return {
    title: goal.title,
    review: step.role === 'Reviewer',
    remaining: remainingTeamChecks(goal),
    request: {
      action: 'require-check' as const,
      id: goal.id,
      job: step.job,
      guidance: text,
      promotes: guide.receipt,
      from,
    },
  }
}
export type PromotionOffer = NonNullable<ReturnType<typeof promotionOffer>>

type Phase = 'closed' | 'confirm' | 'sending' | 'failed'
export function promotionMenu(
  phase: Phase,
  event: 'open' | 'close' | 'send' | 'saved' | 'failed',
): Phase {
  if (phase === 'closed' && event === 'open') return 'confirm'
  if (phase === 'confirm' && event === 'send') return 'sending'
  if (phase === 'sending')
    return event === 'saved' ? 'closed' : event === 'failed' ? 'failed' : phase
  return event === 'close' ? 'closed' : phase
}
