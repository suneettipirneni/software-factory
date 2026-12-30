import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { assertApprovalChanges } from '../shared/approval.ts'
import { task } from '../shared/contracts.ts'
import { goalInput } from '../shared/loops.ts'
import type { RepairProof } from '../shared/repairChanges.ts'
import type { RepairContext } from '../shared/repairs.ts'
import type { openStore } from './storage.ts'

type Storage = Pick<ReturnType<typeof openStore>, 'goals' | 'repairJournal' | 'find' | 'events'>
const uuid = z.uuid()
const brief = goalInput.strip()

function unavailable(): never {
  throw Error('Cannot verify this repair approval. Refresh the final review in its checkout.')
}

// Re-read both the global ownership index and the request-scoped journal on
// every call. The caller checks Git separately and repeats this gate after I/O.
export function approvedRepair(
  storage: Storage,
  project: string,
  scope: string,
  id: string,
  revision: string,
): {
  repair: RepairContext
  proof: RepairProof
  requestId: string
  job: string
} {
  const goals = storage.goals()
  const matches = goals.filter((g) => g.id === id)
  if (matches.length !== 1 || !uuid.safeParse(id).success) unavailable()
  const goal = matches[0]
  const { requestId } = goal
  const input = brief.safeParse(goal)
  if (
    !requestId ||
    !uuid.safeParse(requestId).success ||
    !input.success ||
    !project.trim() ||
    goal.repo !== project ||
    (goal.pipeline?.repo !== undefined && goal.pipeline.repo !== project) ||
    goals.filter((g) => g.requestId === requestId).length !== 1
  )
    unavailable()
  const repair = input.data.repair
  if (
    !repair ||
    repair.target !== scope ||
    (repair.origin && (repair.origin.id !== requestId || repair.origin.workspace === scope))
  )
    unavailable()

  const journal = storage.repairJournal(requestId)
  if (journal.draft || journal.goals.length !== 1 || !isDeepStrictEqual(journal.goals[0], goal))
    unavailable()
  const last = goal.steps.at(-1)
  if (
    goal.status !== 'review' ||
    goal.next !== 'Reviewer' ||
    goal.proposal ||
    !Number.isInteger(goal.cycle) ||
    goal.cycle < 1 ||
    (goal.budget !== null && goal.cycle > goal.budget) ||
    !last ||
    last.failed !== 0 ||
    (last.verification !== undefined &&
      last.verification?.state !== 'checked' &&
      last.verification?.state !== 'missing') ||
    !last.job.trim() ||
    goals.flatMap((g) => g.steps.filter((step) => step.id === last.id || step.job === last.job))
      .length !== 1
  )
    unavailable()

  const rows = journal.tasks.filter((row) => row.id === last.id || row.job === last.job)
  if (rows.length !== 1) unavailable()
  const parsed = task.safeParse(rows[0])
  if (!parsed.success) unavailable()
  const row = parsed.data
  const proof = row.repairProof
  if (
    row.id !== last.id ||
    row.job !== last.job ||
    row.goal !== goal.id ||
    row.repo !== project ||
    (row.profileRole !== undefined && row.profileRole !== 'Reviewer') ||
    (row.goalRole !== undefined && row.goalRole !== 'Reviewer') ||
    (row.goalCycle !== undefined && row.goalCycle !== goal.cycle) ||
    row.requires?.length ||
    !proof ||
    proof.revision !== revision
  )
    unavailable()

  // Treat the stored decision as a new approval. Retained decisions skip
  // evidence, ownership, event replay and the completed Reviewer check.
  const recorded = assertApprovalChanges([], [row], storage)
  if (recorded.length !== 1) unavailable()
  return { repair, proof, requestId, job: last.job }
}
