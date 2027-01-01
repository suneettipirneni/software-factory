import { visualProof } from './visualProof.ts'
import { automaticEvidence } from './automaticReview.ts'
import { acceptanceChecks } from './rechecks.ts'
import type { LocalState } from './contracts.ts'
import { failedTool } from './review.ts'
import { blockers, deliveryProblem } from './deliveries.ts'
import { sessionCode } from './sessionCode.ts'

import type { Goal } from './loops.ts'
type Candidate = { goal?: string; job?: string; id: number }
export function goalBlocker(task: Candidate, goals: Goal[]) {
  if (!task.goal) return
  const goal = goals.find((g) => g.id === task.goal)
  if (!goal) return 'Waiting for the goal checkpoint.'
  const final = goal.steps.at(-1)
  if (final?.id !== task.id || final.job !== task.job || final.role !== 'Reviewer')
    return 'This is an intermediate turn. Open the final review in Goals.'
  if (goal.status === 'exhausted') return 'Verification did not pass. Reuse the goal to try again.'
  if (goal.status !== 'review') return 'Goal ' + goal.status + '. Open Goals to review progress.'
}

type Row = LocalState['tasks'][number]
// Only admission, goal reservation and the one-time legacy migration establish
// ownership. A null owner is historical evidence, never a claimable session.
export type JobOwner = { id: number; repo: string; supersededBy?: string } & (
  | { kind: 'goal'; goal: string }
  | {
      kind: 'delivery' | 'side'
      requestRevision?: string
      launchDigest?: string
      discussion?: {
        channel: string
        root: string
        turn: number
        author: string
        profileId?: string
      }
      browserTool?: boolean
      report?: string
      parent?: number
      replaces?: number
      requires?: number[]
    }
)

export function assertJobOwner(row: Row, owner: JobOwner | null) {
  if (
    !owner ||
    owner.supersededBy ||
    owner.id !== row.id ||
    owner.repo !== row.repo ||
    row.source !== 'Codex' ||
    (owner.kind === 'side') !== Boolean(row.side)
  )
    throw Error('The saved session does not match this Codex job.')
  if ((owner.kind === 'goal' ? owner.goal : undefined) !== row.goal)
    throw Error('Goal checkpoint does not match this delivery.')
  if (owner.kind === 'goal') {
    if (row.report !== undefined || row.replaces !== undefined)
      throw Error('A goal cannot be relabeled as a report delivery.')
    return
  }
  if (
    owner.report !== row.report ||
    owner.replaces !== row.replaces ||
    (owner.kind === 'side' && owner.parent !== row.parent)
  )
    throw Error('The saved session does not match this Codex job.')
  if (owner.requires?.some((id) => !row.requires?.includes(id)))
    throw Error('Prerequisites changed since this delivery started.')
}

type Journal = {
  operatorClips?(job: string): import('./artifacts.ts').Artifact[]
  goals(): Goal[]
  find(job: string): { id: string; outcome: string; owner: JobOwner | null } | undefined
  events(job: string): string[]
}

// Reopening an ancestor suspends downstream work without rewriting history.
// Only a new decision or a change to its supporting proof needs a fresh gate.
function proof(t: Row) {
  return JSON.stringify([
    t.source,
    t.job,
    t.goal,
    t.repo,
    t.report,
    t.replaces,
    t.requires,
    t.stage,
    t.outcome,
    t.following,
    t.side,
    t.evidence,
    t.acceptance,
    t.comments,
    t.failureNote,
    t.repairProof,
    t.reviewAutomation,
    t.visualDecision,
  ])
}

function transition(previous: Row | undefined, row: Row) {
  if (row.decision !== 'Approved') return 'undecided'
  if (previous?.decision === 'Approved' && proof(previous) === proof(row)) return 'retained'
  if (row.source !== 'Codex' && previous?.source !== 'Codex' && !row.job && !row.goal)
    return 'simulation'
  return 'recording'
}

function failedTools(lines: string[]) {
  let failed = false
  let terminal = false
  for (const line of lines) {
    const event = JSON.parse(line)
    terminal = event.type === 'turn.completed'
    if (event.type !== 'item.completed') continue
    if (failedTool(event.item)) failed = true
  }
  if (!terminal) throw Error('Missing completed job journal.')
  return failed
}

function checkGoal(row: Row, goals: Goal[], journal: Journal) {
  // Membership comes from the checkpoint even if the request strips the goal field.
  const owner = goals.find((g) =>
    g.steps.some((step) => step.job === row.job || step.id === row.id),
  )
  if (!owner && row.goal === undefined && row.reviewAutomation !== 'approved') return
  if (!owner || owner.id !== row.goal || owner.repo !== row.repo)
    throw Error('Goal checkpoint does not match this delivery.')
  const problem = goalBlocker({ id: row.id, job: row.job, goal: owner.id }, goals)
  if (problem) throw Error(problem)
  const visual = visualProof(
    owner,
    row.visualDecision,
    row.visualDecision?.kind === 'coverage' && row.job
      ? journal.operatorClips?.(row.job)
      : undefined,
  )
  if (visual.phase === 'pending') throw Error(visual.message)
  if (row.reviewAutomation === 'approved') {
    const receipt = automaticEvidence(owner)
    if (
      !receipt ||
      row.evidence !== receipt.evidence ||
      row.acceptance?.length !== receipt.acceptance.length ||
      row.acceptance.some((c, i) => !c.done || c.text !== receipt.acceptance[i].text)
    )
      throw Error('Automatic review evidence no longer matches the goal.')
  }
  const final = owner.steps.at(-1)!
  if (
    final.outcome !== 'completed' ||
    final.cycle !== owner.cycle ||
    final.failed ||
    final.verification?.state === 'failed' ||
    final.verification?.state === 'incomplete'
  )
    throw Error('Waiting for the final Reviewer to complete.')
  if (
    acceptanceChecks(owner).some((text) => !row.acceptance?.some((c) => c.text === text && c.done))
  )
    throw Error('Verify all goal checks before approval.')
}

function verification(journal: Journal) {
  let goals: Goal[] | undefined
  const verified = new Set<number>()
  function verifyJob(row: Row) {
    if (verified.has(row.id)) return
    if (!row.job || row.side) throw Error('Approval requires a Codex delivery job.')
    const job = journal.find(row.job)
    if (!job || job.id !== row.job || job.outcome !== 'completed')
      throw Error('No completed Codex job for this delivery.')
    assertJobOwner(row, job.owner)
    goals ??= journal.goals()
    checkGoal(row, goals, journal)
    if (
      failedTools(journal.events(row.job)) &&
      !(typeof row.failureNote === 'string' && row.failureNote.trim())
    )
      throw Error('Explain failed commands before approval.')
    verified.add(row.id)
  }
  // An old decision may remain visible without being usable to release new work.
  function verifyParent(parent: Row) {
    try {
      verifyJob(parent)
    } catch (error) {
      throw Error(
        'Cannot verify prerequisite ' +
          sessionCode(parent.id) +
          '. ' +
          (error instanceof Error ? error.message : 'Check its job journal.'),
      )
    }
  }
  function verifyDependencies(row: Row, rows: Row[]) {
    const waiting = blockers(row, rows, verifyParent)
    if (waiting.length)
      throw Error('Waiting for approval of ' + waiting.map(sessionCode).join(', ') + '.')
  }
  return { verifyJob, verifyDependencies }
}

// Recheck the current journal at dispatch. A persisted approval can predate
// job ownership or refer to a turn that has since been superseded.
export function assertLaunchEvidence(row: Row, rows: Row[], journal: Journal) {
  if (row.requires?.length) verification(journal).verifyDependencies(row, rows)
}

export function assertApprovalChanges(before: Row[], rows: Row[], journal: Journal) {
  const recording: Row[] = []
  const prior = new Map(before.map((row) => [row.id, row]))
  const { verifyJob, verifyDependencies } = verification(journal)
  for (const row of rows) {
    const previous = prior.get(row.id)
    if (transition(previous, row) !== 'recording') continue
    const problem = deliveryProblem(row)
    if (problem) throw Error(problem)
    verifyJob(row)
    if (
      (!previous && !row.goal) ||
      (previous &&
        (previous.side ||
          previous.job !== row.job ||
          previous.repo !== row.repo ||
          previous.source !== 'Codex' ||
          previous.goal !== row.goal)) ||
      [...before, ...rows].some((other) => other.id !== row.id && other.job === row.job)
    )
      throw Error('The saved session does not match this Codex job.')
    if (
      previous?.comments?.some(
        (c) => !c.resolved && !row.comments?.some((next) => next.id === c.id && next.resolved),
      )
    )
      throw Error('Resolve existing review threads before approval.')
    if (previous?.requires?.some((id) => !row.requires?.includes(id)))
      throw Error('Prerequisites changed during approval. Refresh the delivery.')
    verifyDependencies(row, rows)
    recording.push(row)
  }
  return recording
}
