import { acceptanceChecks } from './rechecks.ts'
import { z } from 'zod'
import { branchTopic, branchTopicId, type BranchTopic } from './branchTopic.ts'
import { task, type LocalState } from './contracts.ts'
import { deliveryReceipt, type DeliveryReceipt } from './deliveryReceipt.ts'
import { approved } from './deliveries.ts'
import { draftInput } from './goalDrafts.ts'
import {
  goalInput,
  goalPhase,
  goalProgress,
  goalTransition,
  pendingStep,
  type Goal,
  type GoalInput,
} from './loops.ts'
import { roles, turns } from './pipelines.ts'
import { repairProof } from './repairChanges.ts'
import { repairReceipt, type RepairReceipt } from './repairReceipt.ts'

const count = z.int().nonnegative()
const role = z.enum(roles)
const deliveryLimit = 50
const deliveryCounts = z
  .strictObject({
    staged: count,
    attention: count,
    more: z.boolean(),
  })
  .refine(({ staged, attention, more }) => {
    const total = staged + attention
    return total > 0 && total <= deliveryLimit && (!more || total === deliveryLimit)
  })
export const repairProgress = z
  .strictObject({
    phase: z.enum([
      'draft',
      'discarded',
      'working',
      'ready',
      'approval',
      'paused',
      'pausing',
      'blocked',
      'recovering',
      'interrupted',
      'stopped',
      'exhausted',
      'review',
      'approved',
      'unavailable',
    ]),
    role: role.optional(),
    cycle: z.int().positive().optional(),
    turns: count.optional(),
    completed: count.optional(),
    checks: count.optional(),
    verified: count.optional(),
    unresolved: count.optional(),
    revision: repairProof.shape.revision.optional(),
    included: count.max(10).optional(),
    acknowledged: z.boolean().optional(),
    deliveries: deliveryCounts.optional(),
  })
  .refine(({ phase, revision, deliveries }) => !deliveries || (phase === 'approved' && !!revision))
export type RepairProgress = z.infer<typeof repairProgress>
type Journal = {
  // The caller looks up this single draft by receipt.id in the target journal.
  draft?: { project: string; input: GoalInput | null }
  goals: Goal[]
  tasks: LocalState['tasks']
  deliveries?: DeliveryReceipt[]
}

const unavailable = { phase: 'unavailable' } as const
const checkpoint = z.object({
  ...goalInput.shape,
  id: z.string().min(1),
  status: z.enum(['running', 'paused', 'blocked', 'stopped', 'review', 'exhausted']),
  cycle: z.int().positive(),
  next: role,
  steps: z.array(
    z.object({
      role,
      cycle: z.int().positive(),
      id: z.int(),
      job: z.string().min(1),
      failed: count,
      slot: count.optional(),
      verification: z
        .object({ state: z.enum(['checked', 'missing', 'failed', 'incomplete']) })
        .optional(),
      summary: z.string().optional(),
      outcome: z.string().optional(),
    }),
  ),
})

function projectReview(goal: Goal, journal: Journal, progress: RepairProgress): RepairProgress {
  const last = goal.steps.at(-1)
  if (
    !last ||
    last.role !== 'Reviewer' ||
    last.cycle !== goal.cycle ||
    last.outcome !== 'completed' ||
    last.failed ||
    last.verification?.state === 'failed' ||
    last.verification?.state === 'incomplete'
  )
    return unavailable
  const owners = journal.goals.flatMap((g) =>
    g.steps.filter((s) => s.id === last.id || s.job === last.job),
  )
  if (owners.length !== 1) return unavailable
  const matches = journal.tasks.filter((row) => row.id === last.id || row.job === last.job)
  // The checkpoint can arrive before the renderer has journaled its task.
  if (!matches.length) return progress
  if (matches.length !== 1) return unavailable
  const parsed = task.safeParse(matches[0])
  if (!parsed.success) return unavailable
  const row = parsed.data
  if (
    row.id !== last.id ||
    row.job !== last.job ||
    row.goal !== goal.id ||
    row.repo !== goal.repo ||
    row.source !== 'Codex' ||
    (row.profileRole !== undefined && row.profileRole !== 'Reviewer') ||
    (row.goalRole !== undefined && row.goalRole !== 'Reviewer') ||
    (row.goalCycle !== undefined && row.goalCycle !== last.cycle) ||
    row.side ||
    row.report !== undefined ||
    row.replaces !== undefined
  )
    return unavailable
  const verified = acceptanceChecks(goal).filter((text) =>
    row.acceptance?.some((check) => check.text === text && check.done),
  ).length
  const unresolved = row.comments?.filter((comment) => !comment.resolved).length ?? 0
  if (row.decision !== 'Approved') return { ...progress, verified, unresolved }
  // This is the recorded decision only. No claim about the current Git state.
  const proof = row.repairProof
  if (!proof || !approved(row) || verified !== acceptanceChecks(goal).length) return unavailable
  return {
    ...progress,
    phase: 'approved',
    verified,
    unresolved,
    revision: proof.revision,
    included: proof.selected.length,
    acknowledged: proof.acknowledged,
  }
}

function projectCheckpoint(
  receipt: RepairReceipt,
  repo: string,
  sourceTopic: BranchTopic,
  journal: Journal,
): RepairProgress {
  const parsed = repairReceipt.safeParse(receipt)
  const source = branchTopic.safeParse(sourceTopic)
  if (!parsed.success || parsed.data.phase !== 'ready' || !source.success || !repo.trim())
    return unavailable
  const saved = parsed.data
  if (saved.head !== source.data.head || saved.root !== branchTopicId(saved.project, source.data))
    return unavailable
  function linked(input: GoalInput) {
    const repair = input.repair
    return (
      input.repo === repo &&
      (input.pipeline?.repo === undefined || input.pipeline.repo === repo) &&
      repair?.target === saved.target &&
      repair.branch === saved.branch &&
      (!repair.origin ||
        (repair.origin.id === saved.id &&
          repair.origin.root === saved.root &&
          repair.origin.workspace !== saved.target)) &&
      JSON.stringify(repair.topic) === JSON.stringify(source.data)
    )
  }

  const matches = journal.goals.filter((goal) => goal.requestId === saved.id)
  const { draft } = journal
  if (draft) {
    if (draft.project !== repo || matches.length) return unavailable
    if (draft.input === null) return { phase: 'discarded' }
    const parsedDraft = draftInput.safeParse(draft.input)
    if (!parsedDraft.success || !linked(parsedDraft.data)) return unavailable
    return { phase: 'draft', checks: parsedDraft.data.checks.length }
  }
  if (matches.length !== 1) return unavailable
  const goal = matches[0]
  const valid = checkpoint.safeParse(goal)
  if (
    !valid.success ||
    !linked(valid.data) ||
    (goal.budget !== null && goal.cycle > goal.budget) ||
    journal.goals.some((other) => other !== goal && other.id === goal.id)
  )
    return unavailable
  const phase = goalPhase(goal)
  const pending = pendingStep(goal)
  if (phase === 'approval' && !goalTransition(goal, 'approve')) return unavailable
  if ((phase === 'review' || phase === 'exhausted') && goal.next !== 'Reviewer') return unavailable
  const progress: RepairProgress = {
    phase,
    role: phase === 'approval' ? 'Builder' : (pending?.role ?? goal.next),
    cycle: goal.cycle,
    turns: goal.budget === null ? undefined : turns(goal.budget, goal.pipeline),
    completed: goalProgress(goal).completed,
    checks: acceptanceChecks(goal).length,
  }
  return phase === 'review' ? projectReview(goal, journal, progress) : progress
}

const deliveryWindow = z.array(deliveryReceipt).max(deliveryLimit + 1)

// The journal query is already scoped to the current revision. Never
// silently discard a foreign or malformed row and publish a partial count.
function verifiedDeliveries(
  receipt: RepairReceipt,
  journal: Journal,
  progress: RepairProgress,
): DeliveryReceipt[] {
  if (
    receipt.phase !== 'ready' ||
    progress.phase !== 'approved' ||
    !progress.revision ||
    !journal.deliveries
  )
    return []
  const goal = journal.goals.find((g) => g.requestId === receipt.id)
  const origin = goal?.repair?.origin
  if (!goal || !origin || origin.id !== receipt.id || origin.root !== receipt.root) return []
  const rows = deliveryWindow.safeParse(journal.deliveries)
  if (!rows.success) return []
  const seen = new Set<string>()
  let previous = Infinity
  for (const row of rows.data) {
    const attempt = row.attempt.toLowerCase()
    if (
      row.source !== receipt.target ||
      row.goal !== goal.id ||
      row.revision !== progress.revision ||
      row.head !== receipt.head ||
      ('target' in row && row.target === origin.workspace) ||
      row.updated >= previous ||
      seen.has(attempt)
    )
      return []
    seen.add(attempt)
    previous = row.updated
  }
  return rows.data
}

export function approvedDeliveries(
  receipt: RepairReceipt,
  repo: string,
  sourceTopic: BranchTopic,
  journal: Journal,
): DeliveryReceipt[] {
  return verifiedDeliveries(
    receipt,
    journal,
    projectCheckpoint(receipt, repo, sourceTopic, journal),
  )
}

export function projectRepair(
  receipt: RepairReceipt,
  repo: string,
  sourceTopic: BranchTopic,
  journal: Journal,
): RepairProgress {
  const progress = projectCheckpoint(receipt, repo, sourceTopic, journal)
  const rows = verifiedDeliveries(receipt, journal, progress)
  if (!rows.length) return progress
  const visible = rows.slice(0, deliveryLimit)
  const staged = visible.filter((row) => row.phase === 'staged').length
  return {
    ...progress,
    deliveries: { staged, attention: visible.length - staged, more: rows.length > deliveryLimit },
  }
}
