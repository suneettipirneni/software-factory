import type { CiWork } from './ciWork.ts'
import { failureLimit } from './githubFailures.ts'

// Bind the choice to the work the operator saw. Transcript chunks, elapsed
// time and display order can change while the confirmation is open.
function workIdentity({ task, kind, jobs, attempt, head }: CiWork) {
  return JSON.stringify([
    kind,
    attempt,
    head,
    jobs.toSorted((a, b) => a - b),
    task.repo,
    task.id,
    task.source,
    task.job,
    task.dispatchId,
    task.createdAt,
    task.startedAt,
    task.title,
    task.branch,
    task.agent,
    task.profileId,
    task.profile,
    task.profileRole,
    task.parent,
    task.goal,
    task.goalRole,
    task.goalCycle,
    task.handoff?.discussion,
    task.handoff?.attempt,
    task.handoff?.channel,
    task.handoff?.turn,
    task.stage,
    task.outcome,
    task.decision,
    task.paused,
    task.following,
  ])
}

export function ciOverlap(work: CiWork[], selected: number[]) {
  const selection = new Set(selected)
  const rows = work.filter((row) => row.current && row.jobs.some((id) => selection.has(id)))
  const related = new Set(rows.flatMap((row) => row.jobs))
  const matched = selected.filter((id) => related.has(id))
  const remaining = selected.filter((id) => !related.has(id))
  const scope = JSON.stringify([selected.toSorted((a, b) => a - b), rows.map(workIdentity).sort()])
  return { scope, matched, remaining, rows }
}

export type CiOverlap = ReturnType<typeof ciOverlap>
export type CiChoice = { phase: 'idle' } | { phase: 'confirming'; scope: string }

export function ciChoice(
  state: CiChoice,
  event: 'request' | 'all' | 'remaining' | 'cancel',
  overlap: CiOverlap,
  selected: number[],
): CiChoice | { phase: 'verify'; ids: number[]; scope: string } {
  const idle = { phase: 'idle' } as const
  if (
    event === 'cancel' ||
    !selected.length ||
    selected.length > failureLimit ||
    new Set(selected).size !== selected.length ||
    selected.some((id) => !Number.isSafeInteger(id) || id <= 0)
  )
    return idle

  // Reject mismatched selection props and work mutated since the last render.
  const current = ciOverlap(overlap.rows, selected)
  if (current.scope !== overlap.scope) return idle
  if (state.phase === 'confirming' && state.scope !== current.scope) return idle

  if (event === 'request') {
    if (state.phase === 'confirming') return state
    return current.matched.length
      ? { phase: 'confirming', scope: current.scope }
      : { phase: 'verify', ids: [...selected], scope: current.scope }
  }
  if (state.phase !== 'confirming' || !current.matched.length) return idle
  if (event === 'all') return { phase: 'verify', ids: [...selected], scope: current.scope }
  if (event !== 'remaining' || !current.remaining.length) return idle
  // Any current work for a subset also overlaps the original selection.
  const ids = current.remaining
  return { phase: 'verify', ids, scope: ciOverlap(current.rows, ids).scope }
}
