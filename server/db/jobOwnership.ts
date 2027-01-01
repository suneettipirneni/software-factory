import { assertJobOwner, type JobOwner } from '../../shared/approval.ts'
import type { LocalState } from '../../shared/contracts.ts'
import type { Goal } from '../../shared/loops.ts'
import { launchDigest, type Admission } from './admissions.ts'
import { revisionOf } from '../revisions.ts'

type Row = LocalState['tasks'][number]

export function admittedOwner(row: Row, input: Admission): JobOwner {
  return {
    kind: row.side ? 'side' : 'delivery',
    ...(input.session?.handoff &&
      input.origin && {
        discussion: {
          channel: input.session.handoff.channel,
          root: input.session.handoff.discussion,
          turn: input.session.handoff.turn,
          author: input.origin.reporter,
          profileId: input.session.profileId,
        },
      }),
    requestRevision: revisionOf(input),
    launchDigest: launchDigest(row),
    id: row.id,
    repo: row.repo,
    report: row.report,
    parent: row.parent,
    replaces: row.replaces,
    requires: row.requires,
  }
}

// Compare the parsed launch, never a mutable library or a renderer's task
// snapshot. This also works after acknowledgement and process restart.
export function assertLaunchRetry(owner: JobOwner | null, input: Admission) {
  if (!owner && !input.origin && !input.session && input.queueId === undefined) return
  if (
    !owner ||
    owner.kind === 'goal' ||
    owner.supersededBy ||
    owner.requestRevision !== revisionOf(input)
  )
    throw Error(
      'This request ID already belongs to a different or earlier launch. Reopen the original session.',
    )
}

// Goal reservations are checkpointed before runner.start and never carry a
// renderer admission. Only the pending reservation can acquire this job.
export function reservedOwner(id: string, goals: Goal[]): JobOwner | null {
  for (const goal of goals) {
    const step = goal.steps.at(-1)
    if (step?.job === id && goal.status === 'running' && !step.outcome)
      return { kind: 'goal', goal: goal.id, id: step.id, repo: goal.repo }
  }
  return null
}

export function assertResume(previous: Row | undefined, owner: JobOwner | null) {
  if (!previous || !owner || owner.kind === 'goal')
    throw Error('Cannot resume this job outside its original session.')
  assertJobOwner(previous, owner)
  return owner
}

function identity(row: Row) {
  return JSON.stringify([
    row.job,
    row.repo,
    row.source,
    row.side,
    row.goal,
    row.report,
    row.parent,
    row.replaces,
    row.requires,
  ])
}

// Only inspect changed associations. An unchanged previous turn can still be
// present during an unrelated save while its replacement awaits acknowledgement.
export function guardAssociations(
  before: Row[],
  after: Row[],
  lookup: (id: string) => JobOwner | null | undefined,
) {
  const previous = new Map(before.map((row) => [row.id, row]))
  for (const row of after) {
    const old = previous.get(row.id)
    if (old && identity(old) === identity(row)) continue
    if (!row.job) {
      if (old?.job && lookup(old.job))
        throw Error('Cannot detach the saved session from its Codex job.')
      continue
    }
    const owner = lookup(row.job)
    // Synthetic and pre-journal fixtures may have no real job. An actual job
    // without provenance cannot be claimed by saving a task.
    if (owner !== undefined) assertJobOwner(row, owner)
    else if (old?.job && lookup(old.job))
      throw Error('Cannot replace the saved session with an unknown job.')
  }
}
