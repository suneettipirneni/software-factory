import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { LocalState, PauseReason } from '../../shared/contracts.ts'
import { noticeOrigin } from '../../shared/friction.ts'
import { runtime } from '../../shared/models.ts'
import { canAgentWrite } from '../../shared/pipelines.ts'
import { launchDigest, type Admission } from '../db/admissions.ts'
import { assertLaunchRetry, assertResume } from '../db/jobOwnership.ts'
import type { Job, Request } from '../harness.ts'
import type { openStore } from '../storage.ts'
import { permitsVerification } from './verificationPass.ts'

const receipt = runtime.extend({
  reason: z.enum(['manual', 'shutdown']),
  origin: noticeOrigin,
  profile: z.string().min(1),
  profileId: z.string().optional(),
  profileRole: z.string().optional(),
  network: z.boolean(),
  operatorRequest: z.string().min(1),
  restricted: z.boolean(),
})
export type PauseReceipt = z.infer<typeof receipt>
type Journal = ReturnType<typeof openStore>
type Row = LocalState['tasks'][number]
type Result = { id: string; task: Row }
const network = () =>
  process.env.FACTORY_AGENT_NETWORK === undefined || process.env.FACTORY_AGENT_NETWORK === '1'

function standalone(row: Row) {
  return (
    row.source === 'Codex' &&
    !row.side &&
    !row.goal &&
    !row.automation &&
    !row.dispatchId &&
    !row.handoff &&
    !row.investigation &&
    !row.delegation
  )
}

function requireSession(db: Journal, id: string, row: Row | undefined) {
  const job = db.find(id)
  const owner = assertResume(row, job?.owner ?? null)
  if (
    !job ||
    !row ||
    row.job !== id ||
    !standalone(row) ||
    owner.kind !== 'delivery' ||
    owner.discussion ||
    owner.launchDigest !== launchDigest(row) ||
    row.access !== job.access
  )
    throw Error('Reopen the original standalone session.')
  return row
}

// A confirmed thread alone is insufficient: turn/start might never have been
// accepted. Never manufacture a new turn from a prompt after a partial launch.
export function pauseReceipt(
  job: Pick<Job, 'thread' | 'outcome' | 'done' | 'access' | 'events'>,
  reason: PauseReason,
  admission: Admission,
  row: Row,
  profile: string,
) {
  if (
    !job.thread ||
    job.done ||
    job.outcome !== 'running' ||
    !admission.origin ||
    admission.origin.source !== row.id ||
    admission.origin.repo !== row.repo ||
    admission.access !== job.access ||
    admission.origin.reporter !== row.profile
  )
    throw Error('This session is no longer running.')
  let started = false
  let restricted = !permitsVerification(admission.prompt)
  for (const line of job.events) {
    const event = JSON.parse(line)
    if (event.type === 'turn.started') started = true
    if (event.type === 'turn.steered' && !permitsVerification(event.text)) restricted = true
  }
  if (!started) throw Error('Wait for Codex to start the turn before pausing.')
  return receipt.parse({
    reason,
    profile,
    origin: admission.origin,
    network: network(),
    profileId: row.profileId,
    profileRole: row.profileRole,
    model: admission.model,
    effort: admission.effort,
    operatorRequest: admission.prompt,
    restricted,
  })
}

function canWrite(db: Journal, row: Row) {
  const roster = db.profiles()
  const excluded = db.readProduction(row.repo)?.staffing?.excluded ?? []
  return roster.length
    ? canAgentWrite(roster, row.repo, row, excluded)
    : !excluded.includes('build') &&
        (!row.profileRole || row.profileRole === 'Builder') &&
        (row.profileId ? row.profileId === 'build' : row.profile === 'Builder')
}

export function sessionPauses(
  db: Journal,
  active: Map<string, Job>,
  check: () => string,
  start: (input: Request, id: string, admission: Admission) => void,
) {
  const eligible = new WeakMap<Job, Admission>()
  function pause(id: string, reason: PauseReason = 'manual') {
    const profile = check()
    const job = active.get(id)
    const admission = job && eligible.get(job)
    const saved = db.find(id)
    if (!job && saved?.outcome === 'paused' && !saved.owner?.supersededBy) {
      if (reason === 'manual') db.holdPaused(id)
      return { id }
    }
    if (!job?.pause || !admission || saved?.outcome !== 'running')
      throw Error('Only active standalone sessions can pause.')
    const row = requireSession(
      db,
      id,
      db.snapshot().tasks?.find((r) => r.job === id),
    )
    job.pause(pauseReceipt(job, reason, admission, row, profile))
    if (db.find(id)?.outcome !== 'paused')
      throw Error('Could not save this pause. Check the session journal.')
    return { id }
  }
  function resume(id: string, requestId: string, project: string, automatic = false): Result {
    const prior = db.find(id)
    if (
      prior?.outcome !== 'paused' ||
      !prior.thread ||
      prior.owner?.repo !== project ||
      prior.owner.kind !== 'delivery'
    )
      throw Error('This session is not paused in this checkout.')
    const events = db.events(id)
    const first = JSON.parse(events[0] ?? '{}')
    if (first.type !== 'thread.started' || first.thread_id !== prior.thread)
      throw Error('The original thread could not be verified.')
    const terminal = JSON.parse(events.at(-1) ?? '{}')
    const saved = receipt.safeParse(terminal.pause).data
    if (
      !saved ||
      terminal.type !== 'error' ||
      (automatic && (prior.owner.manualHold || saved.reason !== 'shutdown'))
    )
      throw Error('This session requires manual attention.')
    const profile = check()
    if (profile !== saved.profile || (!saved.network && network()))
      throw Error('Restore the original Codex profile and permissions before resuming.')
    const input: Admission = {
      id,
      requestId,
      resumePaused: true,
      origin: saved.origin,
      access: prior.access,
      model: saved.model,
      effort: saved.effort,
      prompt: saved.operatorRequest,
      ...(terminal.reviewRetry?.reviewOnly === true && { retryReview: true }),
    }
    const rows = db.snapshot().tasks ?? []
    if (prior.owner.supersededBy || db.find(requestId)) {
      const next = db.find(requestId)
      const task = rows.find((r) => r.job === requestId)
      if (prior.owner.supersededBy !== requestId || !next || !task)
        throw Error('The session already changed.')
      assertLaunchRetry(next.owner, input)
      return { id: requestId, task }
    }
    const row = requireSession(
      db,
      id,
      rows.find((r) => r.job === id),
    )
    if (
      saved.origin.source !== row.id ||
      saved.origin.repo !== project ||
      saved.origin.reporter !== row.profile ||
      saved.profileId !== row.profileId ||
      saved.profileRole !== row.profileRole ||
      (prior.access === 'workspace-write' && !canWrite(db, row))
    )
      throw Error('The original assignment or its permissions changed.')
    db.acknowledgePaused(id)
    start(
      {
        access: prior.access,
        effort: saved.effort,
        model: saved.model,
        thread: prior.thread,
        origin: saved.origin,
        prompt:
          'Continue the paused assignment on this thread. Check the current state first. Preserve all prior restrictions and do not repeat completed actions. No previous browser grant carries over.',
      },
      requestId,
      input,
    )
    const task = db.snapshot().tasks?.find((r) => r.job === requestId)
    if (!task) throw Error('Could not confirm the resumed session. Reload the workspace.')
    return { id: requestId, task }
  }
  return {
    eligible,
    pause: (id: string) => pause(id),
    resume: (id: string, requestId: string, project: string) => resume(id, requestId, project),
    pauseForShutdown() {
      let count = 0
      for (const [id, job] of active) {
        if (!eligible.has(job)) continue
        try {
          pause(id, 'shutdown')
          count++
        } catch {
          // A missing thread or failed checkpoint is never auto-resumable.
          job.stop()
        }
      }
      return count
    },
    resumeAfterShutdown(project: string) {
      const resumed: Result[] = []
      for (const row of db.snapshot().tasks ?? []) {
        if (row.repo !== project || !row.job || db.find(row.job)?.outcome !== 'paused') continue
        try {
          resumed.push(resume(row.job, randomUUID(), project, true))
        } catch {
          // Leave a manual hold, changed assignment or busy workspace untouched.
        }
      }
      return resumed
    },
  }
}
