import { sessionPrompt } from '../../shared/sessionResult.ts'
import { untouchedReview } from '../../shared/automaticReview.ts'
import { isDeepStrictEqual } from 'node:util'
import { revisionOf } from '../revisions.ts'
import { ciInvestigation } from '../../shared/ciInvestigation.ts'
import { delegation } from '../../shared/delegation.ts'
import type { z } from 'zod'
import type { startRequest, LocalState } from '../../shared/contracts.ts'

type Rows = LocalState['tasks']
type Session = Rows[number]
export type Admission = z.infer<typeof startRequest> & {
  // Internal continuation only. The public startRequest rejects this flag.
  resumePaused?: true
}
type Intent =
  { phase: 'new' } | { phase: 'resume'; previous: Session } | { phase: 'queue'; previous: Session }

function intent(input: Admission, prior?: Session): Intent {
  if (input.id) {
    if (
      !prior ||
      prior.source !== 'Codex' ||
      prior.job !== input.id ||
      prior.repo !== input.origin?.repo
    )
      throw Error('This session has changed. Reload before sending another message.')
    if (Boolean(prior.side) !== Boolean(input.side)) throw Error('The chat type cannot change.')
    return { phase: 'resume', previous: prior }
  }
  if (input.queueId !== undefined) {
    if (
      !prior ||
      input.queueId !== prior.id ||
      prior.stage !== 'Queued' ||
      prior.repo !== input.origin?.repo
    )
      throw Error('This queued delivery has changed. Refresh the queue.')
    if (!isDeepStrictEqual(prior.investigation, input.session?.investigation))
      throw Error('The queued CI investigation changed. Refresh the queue.')
    if (!isDeepStrictEqual(prior.delegation, input.session?.delegation))
      throw Error('The queued Team delegation changed. Refresh the queue.')
    return { phase: 'queue', previous: prior }
  }
  if (prior)
    throw Error('This session number is already in use. Reload before starting another run.')
  return { phase: 'new' }
}

// Recreate the prefix expected by followJournal. The journal contains later
// steering messages, but never the initial prompt or the source of a handoff.
export function admissionRow(input: Admission, rows: Rows, job: string, now: number): Session {
  const origin = input.origin
  if (!origin) throw Error('Missing session origin.')
  const prior = rows.find((r) => r.id === origin.source)
  const action = intent(input, prior)
  const previous = action.phase === 'resume' ? action.previous : undefined
  const context = input.session
  const entries =
    input.resumePaused && previous
      ? [
          ...previous.entries.map((entry) =>
            entry.streaming ? { ...entry, streaming: false } : entry,
          ),
          { kind: 'status' as const, text: 'Session resumed.' },
        ]
      : [...(previous?.entries ?? []), sessionPrompt(input.prompt, previous)]
  const initial = previous ?? {
    ...context,
    automation: prior?.automation ?? context?.automation,
    dispatchId: prior?.dispatchId,
    title: context?.title || prior?.title || input.prompt.slice(0, 120),
    branch: origin.repo,
    // A queued session may already be the source of a nested Team delegation.
    createdAt: typeof prior?.createdAt === 'number' ? prior.createdAt : now,
    profile: origin.reporter,
    report: prior?.report,
    requires: prior?.requires,
    replaces: prior?.replaces,
    folder: prior?.folder,
    pinned: prior?.pinned,
    parent: prior?.parent ?? context?.parent,
  }
  const admitted: Session = {
    ...initial,
    id: origin.source,
    repo: origin.repo,
    job,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Planning',
    following: true,
    seconds: previous?.seconds ?? 0,
    access: input.access,
    model: input.model,
    effort: input.effort,
    startedAt: now,
    lastEvent: now,
    base: entries.length,
    entries,
    browser: input.browser?.id,
    side: input.side,
    outcome: 'running',
    pauseReason: undefined,
    resumedFrom: input.resumePaused ? input.id : undefined,
    paused: undefined,
    startedJob: undefined,
    steerableJob: undefined,
    resumable: false,
    ...(input.retryReview || input.resumePaused
      ? {}
      : {
          acceptance: prior?.acceptance?.map((c) => ({ ...c, done: false })),
          decision: undefined,
          evidence: undefined,
          failureNote: undefined,
          snooze: undefined,
          plan: undefined,
        }),
  }
  if (delegationState(admitted) === 'invalid')
    throw Error('The Team delegation must belong to this project and a standalone session.')
  return admitted
}

export function includeAdmissions(rows: Rows, pending: Rows) {
  if (!pending.length) return rows
  const ids = new Set(pending.map((t) => t.id))
  return [...pending, ...rows.filter((t) => !ids.has(t.id))]
}

// Replaying a journal may add tool output, steering and renderer metadata.
// Its admitted user prompts and original Knowledge selection are immutable.
function evidence(row: Session) {
  const references = row.references ?? []
  const receipts = (row.referenceReceipts ?? []).map(
    ({ id, name, repo, savedAt, version, start, end }) => [
      id,
      name,
      repo,
      savedAt,
      version,
      start,
      end,
    ],
  )
  const base = typeof row.base === 'number' ? row.base : undefined
  const prompts: unknown[] = []
  const limit = Math.min(base ?? 1, row.entries.length)
  for (let index = 0; index < limit; index++) {
    const entry = row.entries[index]
    if (entry.kind !== 'user') continue
    if (entry.previousTeam) {
      const { job, channel, discussion, notes } = entry.previousTeam
      prompts.push([index, 'team', job, channel, discussion, notes])
    }
    if (entry.previousHuman)
      prompts.push([
        index,
        'human',
        entry.previousHuman.job,
        entry.previousHuman.note,
        ...(entry.previousHuman.additional ?? []),
      ])
    const pin = entry.previousResult
    // Preserve existing launch digests for ordinary and pre-upgrade prompts.
    if (!pin) prompts.push([index, entry.text])
    else {
      const result = row.entries[pin.index]
      if ('author' in pin) {
        prompts.push([
          index,
          entry.text,
          pin.job,
          pin.index,
          pin.author,
          pin.created,
          result?.kind,
          result?.text,
          Boolean(result?.streaming),
        ])
        continue
      }
      const source = row.entries[pin.noteIndex]
      const note = source?.teamUpdate
      prompts.push([
        index,
        entry.text,
        pin.job,
        pin.note,
        pin.noteIndex,
        pin.index,
        result?.kind,
        result?.text,
        Boolean(result?.streaming),
        source?.kind,
        note && [
          note.id,
          note.job,
          note.repo,
          note.source,
          note.author,
          note.kind,
          note.body,
          note.created,
          note.replyTo,
        ],
      ])
    }
  }
  // Unpinned jobs retain the exact pre-investigation digest across upgrades.
  const original = [references, receipts, base, prompts]
  if (row.delegation !== undefined) return [...original, { delegation: row.delegation }]
  return row.investigation === undefined
    ? original
    : [...original, row.investigation, row.instructions]
}

export function sameLaunchEvidence(saved: Session, incoming: Session) {
  return isDeepStrictEqual(evidence(saved), evidence(incoming))
}

// Keep a compact check on the job even after the task is removed. A later
// re-import cannot use the same job ID to attach a different prompt.
export function launchDigest(row: Session) {
  // Normalize key order when the saved row came from a different serializer.
  if (row.delegation !== undefined)
    return revisionOf(evidence({ ...row, delegation: delegation.parse(row.delegation) }))
  if (row.investigation === undefined) return revisionOf(evidence(row))
  return revisionOf(evidence({ ...row, investigation: ciInvestigation.parse(row.investigation) }))
}

function delegationState(row: Session) {
  if (row.delegation === undefined) return 'none'
  if (
    row.repo !== row.delegation.repo ||
    row.side ||
    row.goal !== undefined ||
    row.handoff !== undefined ||
    row.investigation !== undefined
  )
    return 'invalid'
  if (row.source === 'Codex' && row.job && row.stage !== 'Queued') return 'admitted'
  if (row.source !== 'Local' || row.job !== undefined) return 'invalid'
  return row.stage === 'Queued' ? 'queued' : 'simulation'
}

// Origin is history, independent of the operator's editable instructions.
function validDelegationTransition(prior: Session | undefined, row: Session, replaced?: Session) {
  const next = delegationState(row)
  if (next === 'invalid') return false
  if (prior && !isDeepStrictEqual(prior.delegation, row.delegation)) return false
  if (
    !prior &&
    row.source === 'Local' &&
    row.replaces !== undefined &&
    !isDeepStrictEqual(replaced?.delegation, row.delegation)
  )
    return false
  if (next === 'none' || !prior) return true
  if (prior.replaces !== row.replaces) return false
  const from = delegationState(prior)
  switch (from) {
    case 'queued':
      return next !== 'queued' || prior.dispatchId === row.dispatchId
    case 'admitted':
    case 'simulation':
      return from === next
    default:
      return false
  }
}

// A queued brief stays editable at launch. Only the actual admission may
// replace its original instructions, and must preserve the workflow pin.
function validInvestigationTransition(prior: Session | undefined, row: Session) {
  if (prior?.investigation === undefined && row.investigation === undefined) return true
  if (row.handoff !== undefined) return false
  if (
    prior &&
    (!isDeepStrictEqual(prior.investigation, row.investigation) || prior.repo !== row.repo)
  )
    return false
  if (row.source === 'Codex' && row.job) return true // checked against the job digest below
  if (row.source !== 'Local' || row.job) return false
  if (!prior) return row.stage === 'Queued'
  return (
    prior.source === 'Local' &&
    prior.dispatchId === row.dispatchId &&
    prior.instructions === row.instructions &&
    prior.entries[0]?.kind === row.entries[0]?.kind &&
    prior.entries[0]?.text === row.entries[0]?.text &&
    (row.stage === prior.stage || (prior.stage === 'Queued' && row.stage === 'Done'))
  )
}

// A live follower may save progress after the service finishes. Retain the
// receipt until the browser acknowledges it or the operator takes over.
function receiptAction(receipt: Session, current: Session) {
  if (receipt.reviewAutomation !== 'approved') return 'acknowledge'
  if (receipt.goal !== current.goal || current.goalRole !== 'Reviewer') return 'conflict'
  return untouchedReview(current, receipt.acceptance ?? []) ? 'retain' : 'acknowledge'
}

// Independent in-flight starts share a tasks revision. Only retire a receipt
// when that exact session/job pair is saved. A parallel save can still carry
// the unchanged queued row while another admission is in transit.
export function reconcileAdmissions(
  before: Rows,
  after: Rows,
  pending: Rows,
  digest?: (job: string, session: number) => string | undefined,
) {
  const accepted: string[] = []
  const decisions = new Map(
    pending.filter((r) => r.reviewAutomation === 'approved').map((r) => [r.id, r]),
  )
  const old = new Map(before.map((r) => [r.id, r]))
  const next = new Map(after.map((r) => [r.id, r]))
  for (const row of after) {
    const prior = old.get(row.id)
    // The service owns automatic decisions. A client can acknowledge an
    // existing receipt, never manufacture one or reverse a manual reopen.
    if (row.reviewAutomation === 'approved') {
      const saved = decisions.get(row.id) ?? prior
      if (
        saved?.reviewAutomation !== 'approved' ||
        saved.decision !== 'Approved' ||
        row.decision !== 'Approved' ||
        saved.goal !== row.goal ||
        saved.job !== row.job ||
        saved.repo !== row.repo
      )
        return { phase: 'conflict' } as const
    }
    const replaced =
      row.replaces === undefined ? undefined : (old.get(row.replaces) ?? next.get(row.replaces))
    if (!validDelegationTransition(prior, row, replaced)) return { phase: 'conflict' } as const
    if (!validInvestigationTransition(prior, row)) return { phase: 'conflict' } as const
    if (row.source !== 'Codex' || !row.job) continue
    if (prior?.source === 'Codex' && prior.job === row.job) {
      if (!sameLaunchEvidence(prior, row)) return { phase: 'conflict' } as const
    } else {
      const expected = digest?.(row.job, row.id)
      if ((row.investigation !== undefined || row.delegation !== undefined) && !expected)
        return { phase: 'conflict' } as const
      if (expected && expected !== launchDigest(row)) return { phase: 'conflict' } as const
    }
  }
  for (const row of pending) {
    const current = next.get(row.id)
    if (current?.job === row.job && current?.repo === row.repo && current.source === 'Codex') {
      if (!sameLaunchEvidence(row, current)) return { phase: 'conflict' } as const
      const action = receiptAction(row, current)
      if (action === 'conflict') return { phase: 'conflict' } as const
      if (action === 'acknowledge') accepted.push(row.job!)
    } else if (JSON.stringify(old.get(row.id)) !== JSON.stringify(current)) {
      return { phase: 'conflict' } as const
    }
  }
  return { phase: 'ready', accepted } as const
}
