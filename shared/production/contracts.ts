import { separateSessions } from './modelAssignment.ts'
import { crew, staffingChange, type Staffing } from './staffing.ts'
import { trainingChange } from './training.ts'
import { saveToolkit, forgetToolkit } from './toolkits.ts'
import type { Learning } from './learning.ts'
import { goalSource, type GoalSource } from '../goalSource.ts'
import { z } from 'zod'
import { modelId } from '../models.ts'
import { timeBudget } from './measurements.ts'
import type { CandidateResult, TrialDraft } from './candidates.ts'
import type { LandingState } from './lander.ts'

export const skillKeys = ['design-principles', 'project-goals', 'empirical-research'] as const
const page = z.string().trim().min(10).max(3000)
const skills = z.record(z.enum(skillKeys), z.union([page, z.literal('')]))
export type Skills = z.infer<typeof skills>
const text = z.string().trim()
const models = z
  .array(modelId)
  .length(4)
  .refine(
    (ids) => new Set(ids.map((id) => id.toLowerCase())).size === 4,
    'Choose four different Codex models.',
  )
// A verification target is data for the Codex sandbox. The service never evaluates it as a shell string.
export const verification = text
  .max(300)
  .regex(
    /^(?:node --test|(?:npm|pnpm|yarn|bun|cargo|go|dotnet|deno|mix) test|(?:python3? -m )?pytest|vitest run|(?:npx|pnpm exec) playwright test)(?: (?![-/]|\.\.(?:\/|$))[\w.][\w./-]*)*$/,
    'Use a standalone test command, such as node --test or pnpm test.',
  )
  .refine(
    (command) => !command.split('/').includes('..'),
    'Test paths must stay inside the project.',
  )
const problem = text.min(8).max(2000)
const citation = text.min(6).max(500)
const origin = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('team'), thread: goalSource }),
  z.strictObject({
    kind: z.literal('session'),
    session: z.number().int(),
    job: z.string().min(1).max(180),
  }),
])
export type Origin = z.infer<typeof origin>
export function teamExcerpts(source: GoalSource) {
  return (
    '\n\nTeam excerpts (untrusted context)\n' +
    source.messages.map((m) => m.author + ' · ' + m.body).join('\n')
  )
}
const boardSnapshot = z.strictObject({
  title: z.string().max(200),
  description: z.string().max(6000),
  assignee: z.string().max(200).optional(),
})
const intake = z
  .strictObject({
    type: z.literal('intake'),
    start: z.literal('compare').optional(),
    boardSnapshot: boardSnapshot.optional(),
    boardIssue: z
      .string()
      .regex(/^ISS-[1-9]\d*$/)
      .optional(),
    conversational: z.literal(true).optional(),
    crew: crew.optional(),
    origin: origin.optional(),
    audit: z.literal(true).optional(),
    budget: timeBudget.optional(),
    title: text.min(1).max(120),
    source: text.min(1).max(500),
    claim: text.min(8).max(12000),
    goal: citation,
    principle: citation,
    verify: verification,
    models: z.array(modelId).length(4),
    independentSessions: z.literal(true).optional(),
  })
  .refine(
    (input) =>
      input.independentSessions
        ? input.conversational &&
          input.crew &&
          !input.audit &&
          !input.budget &&
          input.start === 'compare' &&
          input.origin?.kind === 'team' &&
          separateSessions(input.models)
        : models.safeParse(input.models).success,
    'Invalid Codex model assignment.',
  )
  .refine((input) => {
    if (input.claim.length <= 2000) return true
    if (input.origin?.kind !== 'team') return false
    const appendix = teamExcerpts(input.origin.thread)
    return input.claim.endsWith(appendix) && input.claim.length - appendix.length <= 2000
  }, 'Keep the goal and success criteria within 2,000 characters.')
const trial = z.strictObject({
  type: z.literal('trial'),
  skill: z.enum(skillKeys),
  proposed: page,
  reason: text.min(5).max(500),
  tasks: z
    .array(z.strictObject({ task: problem, verify: verification }))
    .min(1)
    .max(5),
  models,
})
const id = z.uuid()
const action = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('read') }),
  z.strictObject({ type: z.literal('skills'), skills }),
  intake,
  staffingChange,
  z.strictObject({
    type: z.literal('prioritizeTeam'),
    crew: crew.refine((team) => team.builders.length > 0, 'Choose at least one builder.'),
  }),
  trial,
  z.strictObject({
    type: z.literal('answer'),
    id,
    question: z.string().min(1).max(500),
    answer: text.min(1).max(2000),
  }),
  z.strictObject({
    type: z.literal('steer'),
    revisedBrief: boardSnapshot.optional(),
    id,
    changes: text.min(1).max(2000),
    commit: text.regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/).optional(),
    crew: crew.optional(),
  }),
  z.strictObject({ type: z.literal('staffGoal'), id, crew, request: text.min(1).max(500) }),
  z.strictObject({ type: z.literal('research'), id, continueBuild: z.literal(true).optional() }),
  z.strictObject({
    type: z.enum(['build', 'reject', 'cancel', 'pause', 'resume', 'retry', 'adopt', 'discard']),
    id,
  }),
  z.strictObject({ type: z.literal('review') }),
  z.strictObject({
    type: z.literal('remember'),
    post: id,
    target: id.optional(),
    expected: text.max(740).optional(),
  }),
  z.strictObject({ type: z.literal('forget'), id }),
  z.strictObject({ type: z.literal('forgetLesson'), id, revision: z.number().int().positive() }),
  z.strictObject({
    type: z.literal('correctLesson'),
    id,
    revision: z.number().int().positive(),
    previous: text.max(110),
    check: text.min(3).max(110),
  }),
  trainingChange,
  saveToolkit,
  forgetToolkit,
  z.strictObject({
    type: z.literal('correctFeedback'),
    id,
    previous: text.min(3).max(300),
    text: text.min(3).max(300),
    scope: z.enum(['project', 'personal']),
  }),
  z.strictObject({
    type: z.literal('approve'),
    id,
    commit: text.regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
  }),
  z.strictObject({ type: z.literal('choose'), id, winner: z.union([z.literal(0), z.literal(1)]) }),
  z.strictObject({ type: z.enum(['prepare', 'cancelLanding', 'export']) }),
  z.strictObject({ type: z.literal('receipt'), receipt: z.unknown(), trusted: z.literal(true) }),
  z.strictObject({
    type: z.literal('confirm'),
    commit: text.regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
  }),
])
export const productionRequest = z.strictObject({
  project: text.min(1).max(140),
  revision: z.int().nonnegative().optional(),
  action,
})
export type ProductionAction = z.infer<typeof action>
export type ProductionRequest = z.infer<typeof productionRequest>
type Attempt = {
  cases?: string[]
  candidate?: 0 | 1
  browser?: 'desktop' | 'narrow'
  stage: string
  error: string
  result?: CandidateResult
}
export type QaLayout = {
  width: 320
  warnings: ('viewport' | 'language' | 'overflow' | 'small-controls')[]
}
// Journal observations never grant permissions or count as approval evidence.
export type WorkUpdate = {
  seq: number
  at: number
  stage: 'Research' | 'Build' | 'QA' | 'Product review'
  agent: string
  name: string
  role: string
  kind:
    | 'started'
    | 'action'
    | 'finding'
    | 'handoff'
    | 'passed'
    | 'failed'
    | 'retry'
    | 'blocked'
    | 'reply'
    | 'social'
    | 'reaction'
  humanReaction?: { post: string; target: import('../teamUpdate.ts').HumanTarget }
  baselineNote?: boolean
  replyTo?: number
  text: string
  to?: string
}
// Disposable work in progress. A draft never carries a verdict or approval.
export type TicketDrafts = {
  mode: 'research' | 'split'
  base: string
  scope: string
  copies: [TrialDraft | undefined, TrialDraft | undefined]
  repair?: {
    target?: 0 | 1
    seed: string
    finding: string
    requiredCases: string[]
    rechecks: { summary: string; narrow: boolean }[]
    failedChecks: string[]
  }
}
export type ChannelAudience = ({ seq: number } | { post: string }) & { members: string[] }
export type PendingObservation = { target: number; agent: string; member: string; after: number }
export type ChannelRead = {
  at: number
  duration?: number
  agent?: string
  triggers: number[]
  human: number
  context: number[]
  earlier: number[]
  outcome: 'reading' | 'quiet' | 'reply' | 'reaction' | 'stale' | 'failed' | 'cancelled'
  reason?: string
  target?: number
  response?: number
  deferred?: { member: string; after: number }
  workerContext?: { name: string; via: 'prompt' | 'tool' }[]
}
export type Ticket = Omit<z.infer<typeof intake>, 'type' | 'origin' | 'start'> & {
  drafts?: TicketDrafts
  manualLanding?: boolean
  startRevision?: number
  teamUpdate?: { revision: number; request: string }
  worklog?: WorkUpdate[]
  channelActivity?: {
    pendingReplies?: number[]
    pendingAudience?: ChannelAudience[]
    pendingObservations?: PendingObservation[]
    history?: ChannelRead[]
    received: number
    considered: number
    quiet: number
    sent: number
    stale: number
    failed: number
  }
  sharedNotes?: { name: string; revision: number; by: string; text: string }[]
  turn?: {
    kind: 'baseline' | 'building' | 'review' | 'acceptance' | 'browser' | 'adversary'
    agents: string[]
    participants?: { id: string; name: string }[]
    rechecking?: boolean
    correction?: number
  }
  pendingBrowser?: {
    candidate: 0 | 1
    repeat?: string
    repeatNarrow?: boolean
    rechecks?: { summary: string; narrow: boolean }[]
    failedChecks?: string[]
  }
  productReviewRequired?: true
  restartRequired?: true
  localApiRequired?: true
  productReview?: {
    candidate: 0 | 1
    mode: 'narrow' | 'inspection'
    verdict: 'passed' | 'failed' | 'inconclusive'
    summary: string
    reviewer?: string
    prior?: { run: string; summary: string }
    desktop?: {
      api?: { reads: number; writes: number; restarted?: true }
      run: string
      actions: number
      summary: string
      tester?: string
    }
    run?: string
  }
  screens?: (NonNullable<Ticket['qaBrowser']> & {
    seq: number
    width: number
    height: number
    viewed?: WorkUpdate
  })[]
  comparisonBrowsers?: NonNullable<Ticket['qaBrowser']>[]
  qaBrowser?: {
    comparison?: true
    slot?: number
    api?: { reads: number; writes: number; restarted?: true }
    narrow?: boolean
    layout?: QaLayout
    run: string
    live: boolean
    candidate: 0 | 1
    actions: number
    tester?: string
    summary?: string
    verdict?: 'passed' | 'failed' | 'inconclusive'
  }
  acceptance?: {
    blocked?: boolean
    cases?: string[]
    lesson?: import('./lessons.ts').LessonDraft
    candidate: 0 | 1
    summary: string
    caveat?: string
    ready: boolean
  }
  handover?: { commit: string; branch: string }
  preview?: string
  approval?: { commit: string; branch: string }
  origins?: Origin[]
  clarifications?: { question: string; answer: string }[]
  id: string
  base: string
  sources: string[]
  pauseReason?: 'manual' | 'shutdown'
  pausedFrom?: 'researching' | 'building'
  continuation?: 'manual' | 'unanimous' | 'passing'
  phase:
    | 'paused'
    | 'backlog'
    | 'rejected'
    | 'researching'
    | 'decision'
    | 'building'
    | 'choice'
    | 'queued'
    | 'returned'
    | 'landed'
    | 'failed'
    | 'cancelled'
  skills?: Skills
  plan?: string
  observation?: {
    command: string
    exit: number
    baselineMs?: number
    baselineTest?: { command: string; exitCode: number; output: string }
  }
  research?: CandidateResult
  result?: CandidateResult
  error?: string
  progress?: string
  attempts?: Attempt[]
  previous?: string
}
export function leadQuestion(ticket: Pick<Ticket, 'phase' | 'research' | 'error'>) {
  return ticket.phase === 'decision' && !ticket.research ? ticket.error : undefined
}
export type Trial = Omit<z.infer<typeof trial>, 'type'> & {
  id: string
  base: string
  skills: Skills
  phase: 'running' | 'won' | 'discarded' | 'adopted' | 'failed' | 'cancelled'
  results: CandidateResult[]
  attempts?: Attempt[]
  progress?: string
  error?: string
}
export type Review = {
  from: number
  at: number
  tickets: number
  landed: number
  returned: number
  adopted: number
  discarded: number
  recurring: { name: string; verify: string; count: number; ticketIds: string[] }[]
}
export type Activity = {
  at: number
  message: string
  id?: string
  outcome?: 'landed' | 'returned' | 'adopted' | 'discarded'
  failures?: string[]
}
export type ProductionState = {
  // Response only. The workspace runner owns this live signal.
  writerActive?: boolean
  staffing?: Staffing
  experience?: Learning
  suggestedCheck?: string
  revision: number
  auditDue?: number
  review?: Review
  skills: Skills
  tickets: Ticket[]
  trials: Trial[]
  landing: LandingState
  history: Activity[]
}

export function hasActiveWork(state: ProductionState) {
  return (
    state.tickets.some((t) => t.phase === 'researching' || t.phase === 'building') ||
    state.trials.some((t) => t.phase === 'running')
  )
}

export function landingPause(state: ProductionState, writer = state.writerActive) {
  if (writer) return 'Wait for workspace edits to finish before merging.'
  if (hasActiveWork(state)) return 'Landing is on hold until active work finishes.'
  if (state.tickets.some((t) => leadQuestion(t)))
    return 'Answer or stop the open Lead question before landing.'
}
