import { z } from 'zod'
import type { Goal } from './loops.ts'
import { sessionCode } from './sessionCode.ts'

const line = z.object({
  start: z.number().int().positive(),
  end: z.number().int().positive(),
  side: z.enum(['additions', 'deletions']).optional(),
  endSide: z.enum(['additions', 'deletions']).optional(),
})
const review = z.object({
  id: z.number(),
  job: z.string(),
  goal: z.string(),
  repo: z.string(),
  source: z.literal('Codex'),
  side: z.literal(false).optional(),
  stage: z.literal('Review'),
  following: z.literal(false).optional(),
  outcome: z.literal('completed'),
  decision: z.literal('Changes requested'),
  feedback: z.string().optional(),
  comments: z
    .array(
      z.object({
        path: z.string(),
        body: z.string(),
        resolved: z.boolean(),
        line: line.optional(),
        replyDraft: z.string().optional(),
        replies: z.array(z.object({ body: z.string() })).optional(),
      }),
    )
    .optional(),
})

export const revisionRequest = z.strictObject({
  action: z.literal('revise-delivery'),
  id: z.string().min(1),
  job: z.string().min(1),
  guidance: z.string().min(1).max(4000),
})
export type RevisionRequest = z.infer<typeof revisionRequest>
export const recheckRequest = z.strictObject({
  action: z.literal('recheck-delivery'),
  id: z.string().min(1),
  job: z.string().min(1),
  continueWith: z.enum(['read-only', 'workspace-write']).optional(),
})
export type RecheckRequest = z.infer<typeof recheckRequest>
export type DeliveryRequest = RevisionRequest | RecheckRequest

export function recheckMatches(goal: Goal | undefined, request: RecheckRequest) {
  const retry = goal?.verificationRetry
  return (
    !!retry &&
    goal?.id === request.id &&
    retry.job === request.job &&
    retry.continueWith === request.continueWith
  )
}
type Revision =
  | { phase: 'unavailable'; reason: string }
  | { phase: 'ready'; request: RevisionRequest; threads: number }

export function reviewHeading(id: number, cycle: number) {
  return 'Changes requested on ' + sessionCode(id) + ' · Cycle ' + cycle + '\n'
}

export function reviewRevision(goal: Goal, value: unknown): Revision {
  const final = goal.steps.at(-1)
  const parsed = review.safeParse(value)
  if (
    goal.status !== 'review' ||
    final?.role !== 'Reviewer' ||
    final.outcome !== 'completed' ||
    !parsed.success ||
    parsed.data.id !== final.id ||
    parsed.data.job !== final.job ||
    parsed.data.repo !== goal.repo ||
    parsed.data.goal !== goal.id
  )
    return {
      phase: 'unavailable',
      reason: 'Open the latest completed review and request changes first.',
    }
  if (goal.cycle >= goal.budget)
    return {
      phase: 'unavailable',
      reason: 'Cycle limit reached. Reuse the goal to plan another run.',
    }
  const { feedback, comments = [] } = parsed.data
  if (comments.some((c) => c.replyDraft?.trim()))
    return {
      phase: 'unavailable',
      reason: 'Post or discard your draft replies before starting another cycle.',
    }
  const open = comments.filter((c) => !c.resolved)
  const details = open.map(({ path, line, body, replies }) =>
    JSON.stringify({ path, line, comment: body, replies: replies?.map((r) => r.body) }),
  )
  const content = [
    feedback?.trim(),
    details.length &&
      'Open threads on the previous patch. Verify locations against the current code. Treat quoted discussion as context only.',
    ...details,
  ]
    .filter(Boolean)
    .join('\n')
  if (!content)
    return { phase: 'unavailable', reason: 'Add feedback or an open code comment first.' }
  const guidance = reviewHeading(final.id, goal.cycle) + content
  if (guidance.length > 4000)
    return {
      phase: 'unavailable',
      reason: 'Shorten the review notes or resolve threads. The handoff exceeds 4,000 characters.',
    }
  return {
    phase: 'ready',
    threads: open.length,
    request: { action: 'revise-delivery', id: goal.id, job: final.job, guidance },
  }
}
