import { assertApprovalChanges } from '../../shared/approval.ts'
import { reviewState } from '../../shared/automaticReview.ts'
import { task, type LocalState } from '../../shared/contracts.ts'
import { pendingStep, type Goal } from '../../shared/loops.ts'
import { goalTask } from '../../src/goals/goalTask.ts'
import { parseTranscript } from '../../src/transcript/parse.ts'
import { results } from '../codex/loop.ts'

type Rows = LocalState['tasks']
type Journal = {
  find(
    id: string,
  ):
    | Pick<typeof import('./schema.ts').jobs.$inferSelect, 'id' | 'access' | 'owner' | 'outcome'>
    | undefined
  events(id: string): string[]
}

// Only the transition out of the final reservation can issue a receipt.
// Re-saving a checkpoint must never re-approve an operator's reopened review.
export function automaticDelivery(previous: Goal, goal: Goal, rows: Rows, journal: Journal) {
  const final = goal.steps.at(-1)
  const reservation = pendingStep(previous)
  if (
    !final ||
    !reservation ||
    previous.status === 'stopped' ||
    reservation.role !== 'Reviewer' ||
    reservation.cycle !== goal.cycle ||
    reservation.prompt !== final.prompt ||
    reservation.job !== final.job ||
    reservation.id !== final.id ||
    previous.id !== goal.id ||
    previous.repo !== goal.repo ||
    previous.factoryFlow !== 'automatic-v1' ||
    previous.proofPolicy !== goal.proofPolicy ||
    previous.visualReview ||
    previous.repair ||
    goal.status !== 'review' ||
    goal.visualReview ||
    goal.repair
  )
    return
  const existing = rows.filter((r) => r.id === final.id || r.job === final.job)
  const prior = existing[0]
  if (
    existing.length > 1 ||
    (prior &&
      (prior.entries[0]?.kind !== 'user' ||
        prior.entries[0].text !== final.prompt ||
        (!prior.following && (prior.stage !== 'Review' || prior.outcome !== 'completed'))))
  )
    return

  const initial = goalTask(goal, goal.steps.length - 1)
  const candidate = task.safeParse({
    ...(prior ?? initial),
    stage: 'Review' as const,
    outcome: 'completed' as const,
    following: false,
  })
  if (!candidate.success) return
  const state = reviewState(goal, [candidate.data])
  if (state.phase !== 'ready') return
  const logs = new Map<string, string[]>()
  for (const slot of [2, 3, 4, 5]) {
    const index = goal.steps.findLastIndex((s) => s.cycle === goal.cycle && s.slot === slot)
    const step = goal.steps[index]
    const job = journal.find(step.job)
    if (
      job?.outcome !== 'completed' ||
      job.access !== 'read-only' ||
      job.id !== step.job ||
      job.owner?.kind !== 'goal' ||
      job.owner.goal !== goal.id ||
      job.owner.repo !== goal.repo ||
      job.owner.id !== step.id ||
      job.owner.supersededBy
    )
      return
    logs.set(step.job, journal.events(step.job))
  }
  // A missing or inconsistent journal leaves the delivery for manual review.
  // Storage reads and the eventual insert remain outside the validation catch.
  try {
    for (const [id, events] of logs) {
      const index = goal.steps.findIndex((s) => s.job === id)
      const step = goal.steps[index]
      if (JSON.parse(events.at(-1)!).type !== 'turn.completed') return
      const replay: Goal['steps'][number] = {
        ...step,
        commands: [],
        files: [],
        failed: 0,
        evidence: [],
        summary: undefined,
        suites: undefined,
        verification: undefined,
      }
      results({ events, outcome: 'completed' }, replay, goal.repo, {
        ...goal,
        steps: goal.steps.slice(0, index),
      })
      if (
        replay.verification?.state !== 'checked' ||
        replay.verification.reason !== step.verification?.reason ||
        (goal.proofPolicy && JSON.stringify(replay.suites) !== JSON.stringify(step.suites)) ||
        replay.summary !== step.summary
      )
        return
    }
    const transcript = parseTranscript(logs.get(final.job)!.join('\n'))
    const row = task.parse({
      ...candidate.data,
      ...state.receipt,
      entries: [...initial.entries, ...transcript.entries],
      stage: 'Done',
      decision: 'Approved',
      paused: false,
      resumable: false,
      lastEvent: Date.now(),
      seconds: Math.max(0, Math.floor((Date.now() - final.started) / 1000)),
    })
    assertApprovalChanges(rows, [row], {
      goals: () => [goal],
      find: journal.find,
      events: (id) => logs.get(id) ?? [],
    })
    return row
  } catch {
    return
  }
}
