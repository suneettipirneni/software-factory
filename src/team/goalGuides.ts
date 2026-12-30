import { demoMoment } from '../transcript/demoFeedback.ts'
import { promotionOffer, type PromotionOffer } from './promotion.ts'
import { reviewHeading } from '../../shared/reviewRevision.ts'
import { checkHistory, type CheckRef } from './checkAttempts.ts'
import { promotedFrom, latestReview } from '../../shared/rechecks.ts'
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

type CheckStatus = 'Awaiting evidence' | 'Passed' | 'Failed' | 'Missing evidence' | 'Not reviewed'
function checkStatus(goal: Goal, ref: CheckRef, text: string): CheckStatus {
  const review = latestReview(goal)
  const attempt = checkHistory([goal], goal.repo, ref, text, [])[0]
  if (attempt?.cycle === goal.cycle && attempt.id === review?.id) {
    if (attempt.attempt === 'held' || attempt.attempt === 'superseded') return 'Awaiting evidence'
    if (attempt.result.state === 'pass') return 'Passed'
    if (attempt.result.state === 'fail') return 'Failed'
    if (attempt.result.state === 'missing') return 'Missing evidence'
  }
  return ['exhausted', 'stopped', 'review'].includes(goal.status)
    ? 'Not reviewed'
    : 'Awaiting evidence'
}
export type GuideDisplay = {
  offer?: PromotionOffer
  decision?: { goal: string; receipt: string }
  reference?: CheckRef
  check?: CheckStatus
  label: string
  text: string
  displayText?: string
  moment?: ReturnType<typeof demoMoment>
  status: string
  brief?: Task
}

function delivery(
  goal: Goal,
  index: number,
  guide: GoalGuide,
  tasks: Task[],
): Pick<GuideDisplay, 'status' | 'brief'> {
  const next = goal.steps[index + 1]
  if (next) {
    const range = next.guidanceRange
    if (
      !(guide.blockerId && next.answerReceipt === guide.receipt) &&
      (!range || guide.index < range[0] || guide.index >= range[1])
    )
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
  const combined = new Set<GoalGuide>()
  const promotions = new Set<GoalGuide>()
  for (const check of goal.guides ?? []) {
    const prior = promotedFrom(goal, check)
    if (!prior) continue
    promotions.add(check)
    if (prior.job === check.job && !seen.has('guidance-' + goal.id + '-' + check.index))
      combined.add(prior)
  }
  for (const guide of goal.guides ?? []) {
    if (combined.has(guide)) continue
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
      (guide.retry || guide.revision || guide.blockerId
        ? goal.proposal?.agent || goal.pipeline?.steps[goal.slot ?? 0]?.name || goal.next
        : guide.required && goal.steps[index].role === 'Reviewer'
          ? 'next cycle'
          : nextRecipient(goal, index))
    const label =
      (guide.extensionFrom
        ? 'Added cycle ' + (guide.extensionFrom + 1) + ' after '
        : guide.retry
          ? 'Retry after '
          : guide.blockerId
            ? 'Answer to '
            : guide.revision
              ? 'Revision after '
              : guide.required
                ? 'Required check after '
                : 'Guidance after ') +
      sessionCode(goal.steps[index].id) +
      ' → ' +
      recipient.replace(/\s+/g, ' ') +
      (promotions.has(guide) ? ' · From guidance' : '')
    const heading = reviewHeading(goal.steps[index].id, goal.steps[index].cycle)
    const displayText =
      guide.revision && text.startsWith(heading) ? text.slice(heading.length) : undefined
    const moment = displayText ? demoMoment(goal, goal.steps[index], displayText, tasks) : undefined
    const reference =
      guide.revision || guide.required
        ? { goal: goal.id, index: guide.index, receipt: guide.receipt, job: guide.job }
        : undefined
    rows.push({
      id,
      parent,
      channel,
      repo: goal.repo,
      author: 'You',
      created: guide.created,
      locations: guide.locations,
      body: label + '\n\n' + text,
      guidance: {
        offer: promotionOffer(goal, guide, text),
        ...(guide.blockerId ? { decision: { goal: goal.id, receipt: guide.receipt } } : {}),
        reference,
        check: reference ? checkStatus(goal, reference, text) : undefined,
        label,
        displayText: moment?.text ?? displayText,
        moment,
        text,
        ...delivery(goal, index, guide, tasks),
      },
    })
  }
  return rows
}
