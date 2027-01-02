import { verificationGap } from './verificationGap.ts'
import { visualDecision } from './visualProof.ts'
import { artifact } from './artifacts.ts'
import { repairProof } from './repairChanges.ts'
import { discussionCheckpoint } from './discussionCheckpoint.ts'
import { githubTopic } from './githubTopic.ts'
import { delegation } from './delegation.ts'
import { ciInvestigation } from './ciInvestigation.ts'
import { ciTopic } from './ciTopic.ts'
import { branchTopic } from './branchTopic.ts'
import { validChannel } from './branchDiscussion.ts'
import { noticeOrigin } from './friction.ts'
import { teamUpdate } from './teamUpdate.ts'
import { pipeline, roles } from './pipelines.ts'
import { presets } from './teamUsage.ts'
import { modelId, reasoning } from './models.ts'
import { z } from 'zod'
import { replyLimit } from './review.ts'
const manualRun = z
  .object({ id: z.string().min(1).max(512), trigger: z.literal('manual') })
  .strict()
const occurrence = z
  .object({
    id: z.string().min(1).max(512),
    trigger: z.literal('schedule'),
    cadence: z.enum(['Once', 'Hourly', 'Daily', 'Weekly']),
    due: z.number().int(),
    queuedAt: z.number().int(),
    skipped: z.number().int().nonnegative(),
  })
  .strict()
const automationRun = z.discriminatedUnion('trigger', [manualRun, occurrence])
export type AutomationRun = z.infer<typeof automationRun>
export const promptLimit = 65000
const references = z.array(z.string().max(512)).max(200)
// Offsets into the initial user entry avoid storing a second copy of each note.
const referenceReceipt = z
  .object({
    id: z.string().max(512),
    name: z.string(),
    repo: z.string().optional(),
    savedAt: z.number().int().nonnegative().optional(),
    version: z.number().int().positive(),
    start: z.number().int().nonnegative().max(promptLimit),
    end: z.number().int().positive().max(promptLimit),
  })
  .strict()
  .refine((r) => r.end > r.start)
export type ReferenceReceipt = z.infer<typeof referenceReceipt>
const referenceReceipts = z.array(referenceReceipt).max(200)
// Only display context is supplied by the renderer. Permission, task identity,
// previous messages and delivery dependencies come from the admitted request
// and the saved workspace.
const launchContext = z
  .object({
    title: z.string().min(1).max(1000),
    automation: manualRun.optional(),
    profileId: z.string().max(256).optional(),
    profileRole: z.enum(roles).optional(),
    parent: z.number().int().optional(),
    references: references.optional(),
    referenceReceipts: referenceReceipts.optional(),
    delegation: delegation.optional(),
    investigation: ciInvestigation.optional(),
    instructions: z.string().max(65000).optional(),
    playbook: z.string().max(512).optional(),
    handoff: z
      .object({
        discussion: z.string(),
        attempt: z.string(),
        from: z.string(),
        previous: z.number().int().optional(),
        channel: z.string(),
        topic: z.string().max(9000),
        turn: z.number().int().positive(),
        limit: z.number().int().positive().nullable(),
      })
      .strict()
      .optional(),
  })
  .strict()
export const steerRequest = z
  .object({
    blockerId: z.uuid().optional(),
    id: z.uuid(),
    requestId: z.uuid(),
    text: z.string().trim().min(1).max(16000),
  })
  .strict()
const previewGrant = z
  .object({
    id: z.uuid(),
    controlId: z.uuid(),
    frame: z
      .object({
        revision: z.uuid().optional(),
        url: z.string().max(8192),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      })
      .strict()
      .optional(),
  })
  .strict()
export type PreviewGrant = z.infer<typeof previewGrant>
export const pauseRequest = z.strictObject({ id: z.uuid() })
export const resumeRequest = pauseRequest.extend({ requestId: z.uuid() })
export type PauseReason = 'manual' | 'shutdown'
export const startRequest = z
  .object({
    prompt: z.string().trim().min(1).max(promptLimit),
    retryReview: z.literal(true).optional(),
    origin: noticeOrigin.optional(),
    session: launchContext.optional(),
    queueId: z.number().int().optional(),
    requestId: z.uuid().optional(),
    id: z.uuid().optional(),
    access: z.enum(['read-only', 'workspace-write']),
    browser: previewGrant.optional(),
    side: z.boolean().optional(),
    model: modelId.optional(),
    effort: reasoning,
  })
  .strict()
export const ticket = z.object({
  automation: occurrence.optional(),
  dispatchId: z.uuid().optional(),
  title: z.string(),
  repo: z.string(),
  profile: z.string(),
  profileId: z.string().optional(),
  profileRole: z.enum(roles).optional(),
  playbook: z.string(),
  prompt: z.string(),
  createdAt: z.number(),
})
export type Ticket = z.infer<typeof ticket>
export type ScheduledTicket = Ticket & { id: number }
export const schedulePageSize = 100
export const agentExpertise = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[^,\r\n]+$/),
  )
  .max(12)
export const recordItem = z.object({
  id: z.string(),
  kind: z.enum(['Agents', 'Knowledge', 'Playbooks', 'Automations']),
  name: z.string(),
  body: z.string(),
  profile: z.string().optional(),
  role: z.enum(roles).optional(),
  jobTitle: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[^\r\n]+$/)
    .optional(),
  expertise: agentExpertise.optional(),
  cadence: z.enum(['Once', 'Hourly', 'Daily', 'Weekly']).optional(),
  // Earlier knowledge snapshots, oldest first. Legacy references have no history.
  history: z
    .array(
      z.object({
        name: z.string(),
        body: z.string(),
        savedAt: z.number().int().nonnegative().optional(),
        restoredFrom: z.number().int().positive().optional(),
      }),
    )
    .optional(),
  savedAt: z.number().int().nonnegative().optional(),
  restoredFrom: z.number().int().positive().optional(),
  enabled: z.boolean().optional(),
  next: z.number().optional(),
  repo: z.string().optional(),
  model: modelId.optional(),
  effort: reasoning.optional(),
})
export type RecordItem = z.infer<typeof recordItem>
export const report = z.object({
  savedAt: z.number().optional(),
  history: z.array(z.object({ title: z.string(), body: z.string(), at: z.number() })).optional(),
  id: z.string(),
  repo: z.string(),
  title: z.string(),
  body: z.string(),
})
export const issue = z.object({
  id: z.string(),
  source: z.number().optional(),
  body: z.string(),
  repo: z.string(),
  done: z.boolean(),
  priority: z.enum(['Low', 'Normal', 'Urgent']).optional(),
  owner: z.string().optional(),
  fix: z.number().int().optional(),
  resolution: z.string().optional(),
})
export type Issue = z.infer<typeof issue>
export type Report = z.infer<typeof report>
const patchId = z.string().regex(/^[a-f0-9]{64}$/)
const comment = z
  .object({
    resolved: z.boolean(),
    patchId: patchId.optional(),
    replyDraft: z.string().max(replyLimit).optional(),
  })
  .passthrough()
export const task = z
  .object({
    automation: automationRun.optional(),
    id: z.number().int(),
    title: z.string(),
    repo: z.string(),
    branch: z.string(),
    profile: z.string().optional(),
    profileId: z.string().optional(),
    profileRole: z.enum(roles).optional(),
    parent: z.number().int().optional(),
    folder: z.string().max(48).optional(),
    savedEvents: z.array(z.number().int().nonnegative()).optional(),
    references: references.optional(),
    referenceReceipts: referenceReceipts.optional(),
    delegation: delegation.optional(),
    investigation: ciInvestigation.optional(),
    seconds: z.number(),
    report: z.string().optional(),
    replaces: z.number().int().optional(),
    dispatchId: z.uuid().optional(),
    requires: z.array(z.number().int()).optional(),
    visualDecision: visualDecision.optional(),
    reviewAutomation: z.enum(['approved', 'reopened']).optional(),
    decision: z.string().optional(),
    repairProof: repairProof.optional(),
    outcome: z.string().optional(),
    evidence: z.string().optional(),
    failureNote: z.string().optional(),
    goal: z.string().optional(),
    side: z.boolean().optional(),
    acceptance: z.array(z.object({ text: z.string(), done: z.boolean() }).passthrough()).optional(),
    comments: z.array(comment).optional(),
    reviewedPatches: z.array(patchId).optional(),
    stage: z.enum(['Planning', 'Building', 'Testing', 'Queued', 'Review', 'Done']),
    agent: z.enum(['Codex', 'Claude']),
    source: z.enum(['Demo', 'Codex', 'Local']),
    entries: z.array(
      z
        .object({
          kind: z.enum(['user', 'assistant', 'tool', 'diff', 'status']),
          sessionReview: z
            .enum(['reviewing', 'correcting', 'passed', 'blocked', 'stalled', 'failed', 'stopped'])
            .optional(),
          reviewRetry: z.boolean().optional(),
          verificationGap: verificationGap.optional(),
          artifact: artifact.optional(),
          teamUpdate: teamUpdate.optional(),
          previousTeam: z
            .strictObject({
              job: z.uuid(),
              channel: z.string(),
              discussion: z.string(),
              notes: z.array(z.uuid()),
            })
            .optional(),
          previousHuman: z
            .strictObject({
              job: z.uuid(),
              note: z.uuid(),
              additional: z.array(z.uuid()).optional(),
            })
            .optional(),
          previousResult: z
            .strictObject({
              job: z.uuid(),
              note: z.uuid(),
              noteIndex: z.number().int().nonnegative(),
              index: z.number().int().nonnegative(),
            })
            .or(
              z.strictObject({
                job: z.uuid(),
                index: z.number().int().nonnegative(),
                author: z.string().min(1).max(200),
                created: z.number().int().positive().max(8640000000000000),
              }),
            )
            .optional(),
          blockerId: z.uuid().optional(),
          text: z.string(),
          detail: z.string().optional(),
        })
        .passthrough(),
    ),
    job: z.string().optional(),
    following: z.boolean().optional(),
    access: z.enum(['read-only', 'workspace-write']).optional(),
  })
  .passthrough()
const quotedReply = z
  .object({
    id: z.string().min(1).max(300),
    author: z.string().min(1).max(300),
    created: z.number(),
    body: z.string().min(1).max(1800),
  })
  .strict()
export type QuotedReply = z.infer<typeof quotedReply>

const memoryScope = z.enum(['project', 'personal'])
export const memoryReceipt = z.discriminatedUnion('phase', [
  z.strictObject({ phase: z.enum(['saved', 'updated']), scope: memoryScope, id: z.uuid() }),
  z.strictObject({ phase: z.enum(['removed', 'unconfirmed']), scope: memoryScope }),
])
export type MemoryReceipt = z.infer<typeof memoryReceipt>
export const teamPost = z
  .object({
    memoryReceipt: memoryReceipt.optional(),
    skillReceipt: z
      .strictObject({ scope: z.enum(['project', 'global']), label: z.string().min(1).max(1600) })
      .optional(),
    triageIssue: z
      .string()
      .regex(/^ISS-[1-9]\d*$/)
      .optional(),
    boardReply: z.uuid().optional(),
    boardLinks: z.array(z.string().max(80)).max(12).optional(),
    id: z.string(),
    github: githubTopic.optional(),
    branch: branchTopic.optional(),
    ci: ciTopic.optional(),
    repo: z.string(),
    channel: z.string(),
    author: z.string(),
    body: z.string(),
    created: z.number(),
    localOnly: z.literal(true).optional(),
    channelMode: z.enum(['conversation', 'group']).optional(),
    contextIds: z.array(z.string().min(1).max(300)).max(7).optional(),
    quoted: quotedReply.optional(),
    parent: z.string().optional(),
    task: z.number().optional(),
    pinned: z.boolean().optional(),
    reaction: z.boolean().optional(),
    assignment: z.boolean().optional(),
    discussion: discussionCheckpoint.optional(),
    discussionEnd: z.uuid().optional(),
    guideAttempt: z.uuid().optional(),
    guideRecipient: z.string().min(1).max(300).optional(),
    guideFor: z.string().min(1).max(300).optional(),
    locations: z.array(z.string().min(1).max(450)).max(12).optional(),
  })
  .refine(
    (post) => [post.github, post.branch, post.ci].filter(Boolean).length <= 1,
    'A Team post can have only one review source.',
  )
export type TeamPost = z.infer<typeof teamPost>
const teamFollow = z
  .object({
    id: z.string(),
    repo: z.string().min(1),
    channel: z.string().min(1),
    root: z.string().min(1),
  })
  .strict()
  .refine((row) => row.id === JSON.stringify([row.repo, row.channel, row.root]))
export type TeamFollow = z.infer<typeof teamFollow>
const continuationId = z.string().min(1).max(300)
const draftContinuation = z.discriminatedUnion('phase', [
  z.strictObject({
    phase: z.literal('linked'),
    profile: continuationId,
    quote: quotedReply,
    parent: continuationId,
  }),
  z.strictObject({
    phase: z.literal('waiting'),
    profile: continuationId,
    attempt: z.uuid(),
    parent: continuationId.optional(),
    question: quotedReply,
  }),
])
export const teamDraft = z
  .object({
    continuation: draftContinuation.optional(),
    chatOnly: z.literal(true).optional(),
    goalTarget: z.string().min(1).max(8192).optional(),
    proposalId: z.string().min(1).max(512).optional(),
    id: z.string().min(1),
    repo: z.string().min(1),
    channel: z.string().min(1),
    quoted: quotedReply.optional(),
    parent: z.string().optional(),
    body: z.string().max(9000),
    answerTo: teamUpdate.safeExtend({ kind: z.literal('blocker') }).optional(),
    locations: z.array(z.string().min(1).max(450)).max(12).optional(),
    updated: z.number().int().nonnegative(),
  })
  .strict()
  .refine((row) => !row.answerTo || (!!row.parent && row.repo === row.answerTo.repo))
  .refine(
    (row) =>
      !row.continuation ||
      (row.parent === undefined && validChannel.test(row.channel) && !row.quoted && !row.answerTo),
  )
export type TeamDraft = z.infer<typeof teamDraft>

const sessionView = z.object({
  folder: z.string().max(48).optional(),
  name: z.string().trim().min(1).max(56),
  page: z.string(),
  project: z.string(),
  query: z.string(),
  filter: z.string(),
  agent: z.string(),
  agentId: z.string().optional(),
  sort: z.string(),
  layout: z.enum(['board', 'list']),
  source: z.string(),
})
export type SessionView = z.infer<typeof sessionView>
export const widgets = [
  'Needs you',
  'Sessions',
  'Quick start',
  'Recently completed',
  'Watchlist',
] as const
const layout = z.object({
  order: z
    .array(z.enum(widgets))
    .length(widgets.length)
    .refine((a) => new Set(a).size === a.length),
  hidden: z.array(z.enum(widgets)).refine((a) => !a.includes('Sessions')),
  compact: z.boolean(),
  crew: z.boolean(),
})
export type Layout = z.infer<typeof layout>
export const stateChange = z.discriminatedUnion('key', [
  z.object({ key: z.literal('teamUsage'), value: z.enum(presets) }),
  z.object({ key: z.literal('layout'), value: layout }),
  z.object({ key: z.literal('sessionViews'), value: z.array(sessionView) }),
  z.object({ key: z.literal('pipelines'), value: z.array(pipeline) }),
  z.object({
    key: z.literal('teamFollows'),
    value: z
      .array(teamFollow)
      .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
  }),
  z.object({ key: z.literal('teamRead'), value: z.array(z.string()).max(3000) }),
  z.object({
    key: z.literal('teamDrafts'),
    value: z
      .array(teamDraft)
      .max(200)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
  }),
  z.object({ key: z.literal('team'), value: z.array(teamPost) }),
  z.object({ key: z.literal('tasks'), value: z.array(task) }),
  z.object({ key: z.literal('library'), value: z.array(recordItem) }),
  z.object({ key: z.literal('reports'), value: z.array(report) }),
  z.object({ key: z.literal('friction'), value: z.array(issue) }),
  z.object({ key: z.literal('projects'), value: z.array(z.string()) }),
  z.object({ key: z.literal('preferences'), value: z.array(z.string()) }),
])
export type StateChange = z.infer<typeof stateChange>
export type LocalState = { [K in StateChange['key']]: Extract<StateChange, { key: K }>['value'] }
export type Connection = {
  checkoutId?: string
  version: string
  cwd: string
  project: string
  runnerStatus?: import('./availability').RunnerStatus
}
export type End = {
  type: 'end'
  resumable: boolean
  pauseReason?: PauseReason
  outcome: 'failed' | 'completed' | 'interrupted' | 'stopped' | 'paused'
}
