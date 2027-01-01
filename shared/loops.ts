import { canRepeat } from './cycleLimit.ts'
import { latestWorkNote } from './teamUpdate.ts'
import { pendingSuites } from './rechecks.ts'
import {
  resumeRevision,
  revisionRequest,
  recheckRequest,
  type RecheckRequest,
} from './reviewRevision.ts'
import { repairContext } from './repairs.ts'
import { goalSource } from './goalSource.ts'
import type { Runtime } from './models.ts'
import { snapshot } from './pipelines.ts'
import { z } from 'zod'
export const goalInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    repo: z.string().min(1).max(140),
    instructions: z.string().trim().min(1).max(16000),
    checks: z.array(z.string().trim().min(1).max(500)).min(1).max(12),
    budget: z.number().int().min(1).max(5).nullable(),
    write: z.boolean(),
    visualReview: z.literal(true).optional(),
    reviewBuilders: z.boolean().optional(),
    factoryFlow: z.enum(['intent-v1', 'automatic-v1']).optional(),
    pipeline: snapshot.optional(),
    source: goalSource.optional(),
    repair: repairContext.optional(),
  })
  .strict()
const decision = { id: z.string().min(1), proposal: z.string().min(1) }
const guideSource = z
  .strictObject({
    repo: goalInput.shape.repo,
    channel: z.string().min(1).max(180),
    root: z.string().min(1).max(180),
  })
  .optional()
export const loopRequest = z.discriminatedUnion('action', [
  revisionRequest,
  resumeRevision,
  recheckRequest,
  z.strictObject({
    action: z.literal('extend-cycle'),
    budget: z.int().min(1).max(4),
    from: guideSource,
    id: z.string().min(1),
    job: z.string().min(1),
    receipt: z.uuid(),
    guidance: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({
    action: z.literal('retry-stall'),
    from: guideSource,
    id: z.string().min(1),
    job: z.string().min(1),
    receipt: z.uuid(),
    guidance: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({
    action: z.literal('answer-blocker'),
    from: guideSource,
    id: z.string().min(1),
    job: z.uuid(),
    blockerId: z.uuid(),
    receipt: z.uuid(),
    guidance: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({
    action: z.literal('approve-builder'),
    ...decision,
    checkout: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  }),
  z.strictObject({ action: z.literal('reject-builder'), ...decision }),
  z.strictObject({
    action: z.literal('revise-builder'),
    ...decision,
    guidance: z.string().trim().min(1).max(4000),
  }),
  z.object({
    action: z.literal('start'),
    requestId: z.uuid().optional(),
    draftRevision: z.uuid().optional(),
    input: goalInput,
  }),
  z.object({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('cancel-turn'), id: z.string().min(1), job: z.uuid() }),
  z.object({ action: z.literal('pause'), id: z.string() }),
  z.object({ action: z.literal('stop'), id: z.string() }),
  z.object({
    action: z.literal('resume'),
    id: z.string(),
    job: z.string().optional(),
    guidance: z.string().max(4000),
  }),
  z.object({
    action: z.enum(['guide', 'require-check']),
    promotes: z.uuid().optional(),
    receipt: z.uuid().optional(),
    locations: z.array(z.string().min(1).max(450)).max(12).optional(),
    from: guideSource,
    id: z.string().min(1),
    job: z.string().min(1),
    guidance: z.string().max(4000).trim().min(1),
  }),
])
export type GoalInput = z.infer<typeof goalInput>

// A running goal has additional mutable fields. Only its admitted brief
// identifies a retry, including the original permissions and Team excerpt.
const admittedInput = goalInput.strip()
export function sameGoalInput(goal: Goal, input: GoalInput) {
  const original = goal.guides?.find((g) => g.extensionFrom !== undefined)?.extensionFrom
  return (
    JSON.stringify(admittedInput.parse({ ...goal, budget: original ?? goal.budget })) ===
    JSON.stringify(goalInput.parse(input))
  )
}
export type Role = 'Lead' | 'Builder' | 'Tester' | 'Reviewer'
export type Measurement = {
  samples?: number[]
  value: number
  command: string
  guard: string
  cycle: number
  job: string
}
export type GoalGuide = {
  retry?: true
  extensionFrom?: number
  blockerId?: string
  required?: true
  promotes?: string
  revision?: true
  receipt: string
  job: string
  index: number
  created: number
  thread: 'source' | 'goal'
  locations?: string[]
}

export type Step = {
  cancellation?: 'requested' | 'cancelled'
  baseline?:
    { phase: 'missing' | 'unmatched' } | { phase: 'matched'; command: number; exit: number }
  blockerId?: string
  acceptanceRetry?: 'continue' | 'pivot' | 'stall'
  criteria?: import('./rechecks.ts').Criterion[]
  suites?: import('./rechecks.ts').SuiteResult[]
  // Only complete numbered gaps included in this exact dispatched brief.
  recheck?: { reviewJob: string; numbers: number[]; offset: number }
  decisionReceipts?: string[]
  answerReceipt?: string
  directionReceipt?: string
  // Half-open indices in the feedback log actually included in this prompt.
  guidanceRange?: [number, number]
  gate?:
    | { state: 'met'; command: string; test: string }
    | { state: 'invalid'; reason: string; regression?: true }
    | { state: 'measured'; sample: Measurement }
  trial?: { state: 'retained' | 'rejected'; reason: string }

  agent?: string
  slot?: number
  role: Role
  cycle: number
  id: number
  job: string
  started: number
  outcome?: string
  summary?: string
  evidence?: string[]
  artifacts?: import('./artifacts.ts').Artifact[]
  teamUpdates?: import('./teamUpdate.ts').TeamUpdate[]
  duty?: Duty
  milestones?: { step: string; status: string }[]
  unverifiedTests?: string[]
  deniedProbe?: true
  probeRecheck?: true
  proofRetry?: 'retry' | 'blocked'
  planning?: 'retry' | 'blocked' | 'ready'
  discovery?: { state: 'empty' | 'restored'; command: string }
  verification?: { state: 'checked' | 'missing' | 'failed' | 'incomplete'; reason: string }
  commands: string[]
  failed: number
  files: string[]
  prompt: string
}
export type BuilderProposal = {
  id: string
  created: number
  prompt: string
  cycle: number
  slot: number
  agent: string
  access: 'read-only' | 'workspace-write'
  model?: string
  effort: Runtime['effort']
  from?: number
}
export type BuilderDecision = {
  checkout?: Pick<import('./builderCheckout.ts').BuilderCheckout, 'revision' | 'git'>
  proposal: string
  at: number
  agent: string
  cycle: number
  slot: number
  action: 'approved' | 'revised' | 'rejected'
  guidance?: string
  job?: string
}
export type FileGuard =
  | { phase: 'watching' | 'verified'; checkout?: string; files: { path: string; digest: string }[] }
  | { phase: 'held'; reason: 'changed'; path: string }
  | { phase: 'held'; reason: 'unavailable' | 'checkout-changed' | 'checkout-unavailable' }

export type Duty = { text: string; checks: number[] }
export type Goal = GoalInput & {
  shutdownPause?: { job?: string }
  projectSkills?: import('./production/contracts.ts').Skills
  proofPolicy?: 'independent-v1'
  assignmentPolicy?: 'slots-v1'
  testGuard?: FileGuard
  outputGuard?: FileGuard
  verificationRetry?: { job: string; cycle: number; continueWith?: RecheckRequest['continueWith'] }
  baselinePolicy?: 'observed-v1' | 'observed-v2'
  best?: Measurement
  misses?: number
  requestId?: string
  proposal?: BuilderProposal
  decisions?: BuilderDecision[]
  id: string
  steps: Step[]
  status: 'running' | 'paused' | 'stopped' | 'review' | 'exhausted' | 'blocked'
  note: string
  feedback: string[]
  guides?: GoalGuide[]
  stall?: { job: string; evidence: string; kind?: 'acceptance' }
  slot?: number
  next: Role
  cycle: number
  started: number
}

// The durable status is also consumed by older clients. The in-flight step
// distinguishes a pending pause or interrupted checkpoint from a safe boundary.
export function pendingStep(g: Goal) {
  const step = g.steps.at(-1)
  // Before outcomes were recorded, a summary indicated a completed step.
  return step && !step.outcome && !step.summary ? step : undefined
}

export function goalPhase(g: Goal) {
  switch (g.status) {
    case 'running':
      return pendingStep(g) ? 'working' : 'ready'
    case 'paused':
      if (g.proposal) return 'approval'
      return pendingStep(g) ? 'pausing' : 'paused'
    case 'blocked':
      return pendingStep(g) ? 'recovering' : 'blocked'
    default:
      return g.status
  }
}

export type GoalPhase = ReturnType<typeof goalPhase>
export type GoalEvent =
  | 'ask'
  | 'answer'
  | 'propose'
  | 'approve'
  | 'revise'
  | 'reject'
  | 'dispatch'
  | 'cancel-turn'
  | 'pause'
  | 'resume'
  | 'guide'
  | 'stop'
  | 'restart'
  | 'failure'
  | 'advance'
  | 'stall'
  | 'retry-stall'
  | 'extend-cycle'
  | 'plateau'
  | 'recheck-delivery'
  | 'repair-recheck'
  | 'request-changes'
  | 'verified'
  | 'exhausted'

// Transitions target the persisted status. Reserving or settling a step in
// the same checkpoint determines the resulting phase. Missing events are illegal.
const active = { stop: 'stopped', failure: 'blocked' } as const
const inFlight = {
  ask: 'blocked',
  ...active,
  restart: 'blocked',
  stall: 'paused',
  plateau: 'exhausted',
  verified: 'review',
  exhausted: 'exhausted',
} as const
const transitions: Record<GoalPhase, Partial<Record<GoalEvent, Goal['status']>>> = {
  ready: { ...active, dispatch: 'running', pause: 'paused', restart: 'blocked', propose: 'paused' },
  approval: { stop: 'stopped', approve: 'running', revise: 'paused', reject: 'stopped' },
  working: {
    ...inFlight,
    'cancel-turn': 'blocked',
    pause: 'paused',
    guide: 'running',
    advance: 'running',
  },
  pausing: { ...inFlight, 'cancel-turn': 'blocked', advance: 'paused' },
  paused: { ...active, 'repair-recheck': 'running', resume: 'running', 'retry-stall': 'paused' },
  recovering: { ...inFlight, 'cancel-turn': 'blocked', advance: 'blocked' },
  blocked: { ...active, answer: 'paused', resume: 'running' },
  stopped: {},
  review: { 'request-changes': 'paused', 'recheck-delivery': 'paused' },
  exhausted: { 'extend-cycle': 'paused' },
}

export function answerFor(goal: Goal, step: Step) {
  if (step.blockerId)
    return goal.guides?.find((a) => a.job === step.job && a.blockerId === step.blockerId)
}
export function questionStatus(goal: Goal, step: Step) {
  if (!step.blockerId) return
  if (answerFor(goal, step)) return 'Answered'
  return waitingQuestion(goal)?.job === step.job ? 'Needs input' : 'Closed'
}
function unanswered(g: Goal) {
  const step = g.steps.at(-1)
  return step?.blockerId && !answerFor(g, step)
}

export function waitingQuestion(g: Goal) {
  const step = g.steps.at(-1)
  const note = latestWorkNote(step?.teamUpdates)
  if (
    g.status === 'blocked' &&
    unanswered(g) &&
    step?.outcome === 'completed' &&
    step.role === g.next &&
    step.cycle === g.cycle &&
    (!g.pipeline || step.slot === g.slot) &&
    note?.kind === 'blocker' &&
    note.id === step.blockerId &&
    note.job === step.job &&
    note.repo === g.repo &&
    note.source === step.id &&
    note.author === (step.agent || step.role)
  )
    return note
}

export function goalTransition(g: Goal, event: GoalEvent) {
  const lastTurn = g.steps.at(-1)
  if (
    event === 'recheck-delivery' &&
    (g.factoryFlow !== 'automatic-v1' ||
      g.repair ||
      g.visualReview ||
      g.verificationRetry ||
      g.testGuard?.phase !== 'verified' ||
      g.outputGuard?.phase !== 'held' ||
      !['changed', 'checkout-changed'].includes(g.outputGuard.reason) ||
      lastTurn?.role !== 'Reviewer' ||
      lastTurn.cycle !== g.cycle ||
      lastTurn.outcome !== 'completed' ||
      g.pipeline?.steps.map((s) => s.role).join() !== 'Lead,Builder,Tester,Tester,Tester,Reviewer')
  )
    return
  if (event === 'cancel-turn' || (event === 'resume' && lastTurn?.cancellation)) {
    if (
      !lastTurn ||
      lastTurn.cycle !== g.cycle ||
      lastTurn.role !== g.next ||
      lastTurn.slot !== g.slot ||
      g.steps.slice(0, -1).some((s) => s.job === lastTurn.job || s.id === lastTurn.id)
    )
      return
    if (event === 'cancel-turn') {
      if (!pendingStep(g) || lastTurn.cancellation) return
    } else if (lastTurn.cancellation !== 'cancelled' || lastTurn.outcome !== 'stopped') return
  }
  if (event === 'extend-cycle') {
    const last = g.steps.at(-1)
    if (
      g.cycle !== g.budget ||
      g.budget >= 5 ||
      g.budget < 1 ||
      g.pipeline?.flow?.kind === 'climb' ||
      g.proposal ||
      g.stall ||
      g.next !== 'Reviewer' ||
      last?.role !== 'Reviewer' ||
      last.cycle !== g.cycle ||
      last.outcome !== 'completed' ||
      last.verification?.state !== 'failed' ||
      last.blockerId ||
      g.steps.slice(0, -1).some((s) => s.job === last.job || s.id === last.id)
    )
      return
  }
  if (event === 'repair-recheck') {
    const retry = g.verificationRetry
    if (
      !retry ||
      retry.cycle !== g.cycle ||
      retry.continueWith !== (g.write ? 'workspace-write' : 'read-only') ||
      g.factoryFlow !== 'automatic-v1' ||
      g.repair ||
      g.visualReview ||
      !g.stall ||
      g.testGuard?.phase !== 'verified' ||
      g.outputGuard?.phase !== 'watching'
    )
      return
    const start = g.steps.findIndex(
      (s) =>
        s.job === retry.job &&
        s.cycle === g.cycle &&
        s.role === 'Reviewer' &&
        s.outcome === 'completed',
    )
    if (start < 0) return
    const turns = g.steps.slice(start + 1).filter((s) => s.outcome === 'completed' && !s.proofRetry)
    if (
      turns.length !== 4 ||
      new Set(g.steps.map((s) => s.job)).size !== g.steps.length ||
      new Set(g.steps.map((s) => s.id)).size !== g.steps.length ||
      !turns.every((turn, index) => {
        const slot = index + 2
        return (
          turn.slot === slot &&
          turn.role === (slot === 5 ? 'Reviewer' : 'Tester') &&
          turn.cycle === g.cycle
        )
      })
    )
      return
    if (
      !lastTurn?.criteria?.some((c) => c.state === 'fail') &&
      !turns.some((s) => s.suites?.some((suite) => suite.state === 'failed'))
    )
      return
  }
  if (event === 'retry-stall' || event === 'resume' || event === 'repair-recheck') {
    if (unanswered(g)) return
    if (event === 'retry-stall' && !g.stall) return
    if (g.stall) {
      const last = g.steps.at(-1)
      if (
        !canRepeat(g) ||
        last?.role !== 'Reviewer' ||
        last.outcome !== 'completed' ||
        last.cycle !== g.cycle ||
        last.job !== g.stall.job ||
        g.steps.some((step) => step !== last && step.job === last.job)
      )
        return
    }
  }
  if (event === 'answer' && !waitingQuestion(g)) return
  const step = pendingStep(g)
  if (
    event === 'request-changes' &&
    (!canRepeat(g) ||
      g.steps.at(-1)?.role !== 'Reviewer' ||
      g.steps.at(-1)?.outcome !== 'completed')
  )
    return
  if (event === 'propose' && (!g.reviewBuilders || g.next !== 'Builder')) return
  if (
    (event === 'approve' || event === 'revise') &&
    (!g.reviewBuilders ||
      g.next !== 'Builder' ||
      step ||
      g.proposal?.cycle !== g.cycle ||
      g.proposal.slot !== (g.slot ?? 0))
  )
    return
  if (
    event === 'stall' &&
    (step?.role !== 'Reviewer' ||
      (g.cycle < 2 && g.verificationRetry?.cycle !== g.cycle) ||
      !canRepeat(g))
  )
    return
  if (
    event === 'guide' &&
    step?.role === 'Reviewer' &&
    !canRepeat({ cycle: step.cycle, budget: g.budget })
  )
    return
  if ((event === 'verified' || event === 'exhausted') && step?.role !== 'Reviewer') return
  if (event === 'plateau' && (step?.role !== 'Reviewer' || g.pipeline?.flow?.kind !== 'climb'))
    return
  if (event === 'exhausted' && canRepeat(g)) return
  return transitions[goalPhase(g)][event]
}

// Count completed assignments, not dispatches. Retries reuse a slot and the
// optional Lead is only run once. A fresh cycle cannot inherit prior checks.
export function goalProgress(goal: Goal) {
  const assignments = new Map<string, Step>()
  for (const step of goal.steps) {
    assignments.set(step.cycle + ':' + (step.slot ?? step.role), step)
    if (step.job === goal.verificationRetry?.job) {
      for (const slot of [2, 3, 4, 5]) assignments.delete(step.cycle + ':' + slot)
    }
  }
  const current = [...assignments.values()]
  const completed = current.filter(
    (s) =>
      !s.proofRetry &&
      (!s.planning || s.planning === 'ready') &&
      !s.blockerId &&
      s.outcome === 'completed' &&
      s.summary?.trim(),
  )
  const testers = goal.pipeline?.steps.filter((s) => s.role === 'Tester').length ?? 1
  const outstanding = new Set(pendingSuites(goal).map((suite) => suite.slot))
  const checked = completed.filter(
    (s) =>
      s.cycle === goal.cycle &&
      s.role === 'Tester' &&
      s.verification?.state === 'checked' &&
      !outstanding.has(goal.pipeline ? s.slot! : 0),
  ).length
  return { completed: completed.length, checked, testers }
}
