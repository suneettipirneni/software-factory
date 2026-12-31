import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { timeBudget, medianMs, type TimeBudget } from '../../shared/production/measurements.ts'
import { mutationCoverage, suiteVerdict } from './evidence.ts'
import { verification } from '../../shared/production/contracts.ts'
import {
  landingPlatforms,
  type LandingState,
  type LandingCandidate,
  type LandingBatch,
} from '../../shared/production/lander.ts'
import { requireHead, syntheticCommit, PatchConflict } from './landerGit.ts'
import { landingRunner } from './landerRunner.ts'

const transitions = {
  enqueue: ['idle', 'checking', 'ready', 'failed', 'landed', 'cancelled'],
  prepare: ['idle', 'failed', 'cancelled', 'landed'],
  receipt: ['checking'],
  export: ['checking'],
  cancel: ['idle', 'checking', 'ready', 'failed', 'cancelled', 'landed'],
  confirm: ['ready'],
} satisfies Record<string, LandingState['phase'][]>

function requireEvent(state: LandingState, event: keyof typeof transitions) {
  const allowed: readonly string[] = transitions[event]
  if (!allowed.includes(state.phase))
    throw Error('Cannot ' + event + ' while landing is ' + state.phase + '.')
}

export function createLanding(): LandingState {
  return {
    phase: 'idle',
    base: '',
    branch: null,
    queue: [],
    active: null,
    history: [],
    returned: [],
    tip: null,
    pending: [],
    passed: [],
    command: null,
  }
}

const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const candidateSchema = z.strictObject({
  id: z.string().trim().min(1).max(256),
  title: z.string().trim().min(1).max(500),
  base: oid,
  verify: verification,
  budget: timeBudget.optional(),
  audit: z.literal(true).optional(),
  patch: z
    .string()
    .min(1)
    .max(2 * 1024 * 1024),
})

export function enqueueLanding(state: LandingState, candidate: LandingCandidate): LandingState {
  requireEvent(state, 'enqueue')
  const item = candidateSchema.parse(candidate)
  if (
    state.queue.some((c) => c.id === item.id) ||
    state.history.some((b) => b.candidateIds.includes(item.id))
  )
    throw Error('Already submitted. Use a fresh candidate ID after correction.')
  if (state.queue.length && item.base !== state.base)
    throw Error('Candidate is based on a different commit.')
  return {
    ...state,
    branch: state.queue.length ? state.branch : null,
    queue: [...state.queue, item],
    base: item.base,
    phase: state.phase === 'landed' ? 'idle' : state.phase,
  }
}

function rejectBatch(state: LandingState, batch: LandingBatch, error: string) {
  state.history.push({ ...batch, status: 'failed', error })
  state.active = null
  const ids = batch.candidateIds
  if (ids.length === 1) {
    const index = state.queue.findIndex((c) => c.id === ids[0])
    state.returned.push(...state.queue.splice(index, 1))
  } else {
    const half = Math.ceil(ids.length / 2)
    state.pending.unshift(ids.slice(0, half), ids.slice(half))
  }
}

// A passing half is already present in the new synthetic commit. Its guards
// still apply even when its patch is no longer part of the pending group.
function requirements(candidates: LandingCandidate[]) {
  const limits = new Map<string, TimeBudget>()
  for (const { budget } of candidates) {
    if (!budget) continue
    const previous = limits.get(budget.name)
    if (!previous || budget.maxMs < previous.maxMs) limits.set(budget.name, budget)
  }
  return {
    ...(limits.size ? { budgets: [...limits.values()] } : {}),
    ...(candidates.some((c) => c.audit) ? { audit: true as const } : {}),
  }
}

// Walk halves left-to-right. Each pass becomes the parent of the next check,
// so even changes which only fail together cannot bypass combined verification.
function advance(root: string, state: LandingState) {
  while (state.pending.length) {
    const candidateIds = state.pending.shift()!
    const base = state.tip ?? state.base
    const candidates = candidateIds.map((id) => state.queue.find((c) => c.id === id)!)
    const batch: LandingBatch = {
      verify: verification.parse(candidates[0].verify),
      ...requirements(
        state.queue.filter((c) => candidateIds.includes(c.id) || state.passed.includes(c.id)),
      ),
      id: randomUUID(),
      base,
      candidateIds,
      checks: [],
      commit: '',
      status: 'checking',
    }
    try {
      batch.commit = syntheticCommit(root, base, candidates, batch.id)
      state.active = batch
      state.phase = 'checking'
      break
    } catch (error) {
      if (!(error instanceof PatchConflict)) throw error
      rejectBatch(state, batch, error.message)
    }
  }
  if (!state.active) state.phase = state.tip ? 'ready' : 'failed'
  requireHead(root, state.base, state.branch)
  return state
}

export function prepareLanding(root: string, state: LandingState): LandingState {
  requireEvent(state, 'prepare')
  if (!state.queue.length) throw Error('No queued candidates.')
  const next = structuredClone(state)
  next.branch = requireHead(root, state.base, state.branch)
  next.command = null
  // A different test starts the next batch. Never skip a waiting change to fill a slot.
  const group: string[] = []
  for (const candidate of next.queue) {
    if (group.length === 3 || candidate.verify !== next.queue[0].verify) break
    group.push(candidate.id)
  }
  next.pending = [group]
  return advance(root, next)
}

export function exportLanding(root: string, state: LandingState) {
  requireEvent(state, 'export')
  requireHead(root, state.base, state.branch)
  return landingRunner(root, state.active!)
}

// Receipts are operator attestations. Bind identical argv (including setup)
// across hosts and retries within a split, and reject simple no-op invocations.
function testCommand(value: string, expected: string) {
  try {
    const args = z.array(z.string()).parse(JSON.parse(value))
    const separator = args.indexOf('--')
    if (separator !== 0 && !(args[0] === '--setup' && separator >= 2)) return false
    const command = args.slice(separator + 1)
    return (
      JSON.stringify(args) === value &&
      JSON.stringify(command) === JSON.stringify(expected.split(' '))
    )
  } catch {
    return false
  }
}

const receiptSchema = z.strictObject({
  batchId: z.string().uuid(),
  commit: oid,
  platform: z.enum(landingPlatforms),
  command: z.string().max(1024),
  durationMs: z.number().int().nonnegative(),
  exitCode: z.number().int().nonnegative(),
  output: z.string().max(6000),
})

function checkMeasurements(batch: LandingBatch, output: string) {
  if (batch.audit && !mutationCoverage(output))
    throw Error('Missing mutation audit coverage. Run the complete suite.')
  let regression: string | undefined
  for (const { name, maxMs } of batch.budgets ?? []) {
    const median = medianMs(output, name)
    if (median === undefined)
      throw Error('Missing timing samples for ' + name + '. Run the complete suite.')
    if (median > maxMs) regression = name + ' median ' + median + ' ms exceeds ' + maxMs + ' ms'
  }
  return regression
}

export function recordLanding(
  root: string,
  state: LandingState,
  receipt: unknown,
  trusted: boolean,
): LandingState {
  requireEvent(state, 'receipt')
  if (trusted !== true) throw Error('Review and trust the check receipt first.')
  const check = receiptSchema.parse(receipt)
  const next = structuredClone(state)
  const batch = next.active!
  if (check.batchId !== batch.id || check.commit !== batch.commit)
    throw Error('Stale landing receipt.')
  if (batch.checks.some((c) => c.platform === check.platform))
    throw Error('Duplicate platform receipt.')
  if (next.command && next.command !== check.command)
    throw Error('Run the same command on each platform and split.')
  if (!testCommand(check.command, batch.verify))
    throw Error('Run the approved test command: ' + batch.verify)
  requireHead(root, state.base, state.branch)
  const verdict = suiteVerdict(check.output, check.exitCode, 'completed')
  if (!verdict) throw Error('Missing or contradictory test output. Run the suite again.')
  const regression = verdict === 'failed' ? undefined : checkMeasurements(batch, check.output)
  next.command = check.command
  batch.checks.push(check)
  if (check.exitCode !== 0) rejectBatch(next, batch, check.platform + ' exited ' + check.exitCode)
  else if (regression) rejectBatch(next, batch, check.platform + ' ' + regression)
  else if (batch.checks.length === landingPlatforms.length) {
    next.history.push({ ...batch, status: 'passed' })
    next.passed.push(...batch.candidateIds)
    next.tip = batch.commit
    next.active = null
  } else return next
  return advance(root, next)
}

export function cancelLanding(state: LandingState): LandingState {
  requireEvent(state, 'cancel')
  if (!state.queue.length) throw Error('Nothing to cancel.')
  if (state.phase === 'cancelled')
    return { ...createLanding(), history: state.history, returned: state.returned }
  const next = structuredClone(state)
  if (next.active) next.history.push({ ...next.active, status: 'cancelled' })
  return {
    ...next,
    phase: 'cancelled',
    active: null,
    tip: null,
    pending: [],
    passed: [],
    command: null,
  }
}

// The operator performs the fast-forward outside Factory. Never update a ref.
export function confirmLanded(root: string, state: LandingState, commit: string): LandingState {
  requireEvent(state, 'confirm')
  if (!commit || commit !== state.tip) throw Error('Stale landing confirmation.')
  requireHead(root, commit, state.branch)
  return {
    ...state,
    phase: 'landed',
    base: commit,
    queue: state.queue.filter((c) => !state.passed.includes(c.id)),
    tip: null,
    passed: [],
    command: null,
  }
}
