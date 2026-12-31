import { validChannel } from './branchDiscussion.ts'
import { z } from 'zod'
import { roles, agentInstructionLimit } from './pipelines.ts'
import { runtime } from './models.ts'

const id = z.string().min(1).max(300)
export const threadBrief = z
  .object({
    repo: id,
    channel: z.string().regex(validChannel),
    parent: id,
    focus: id.optional(),
    messages: z
      .array(
        z
          .object({ id, author: id, body: z.string().min(1).max(1800), clipped: z.boolean() })
          .strict(),
      )
      .min(1)
      .max(7),
  })
  .strict()
  .refine(
    (b) =>
      new Set(b.messages.map((m) => m.id)).size === b.messages.length &&
      b.messages[0]?.id === b.parent &&
      (!b.focus || b.messages.slice(1).some((m) => m.id === b.focus)) &&
      b.messages.reduce((n, m) => n + JSON.stringify(m).length, 0) <= 20000,
  )
export type ThreadBrief = z.infer<typeof threadBrief>
const speaker = z.object({
  agent: z.object({
    kind: z.literal('Agents'),
    id,
    name: id,
    body: z.string().max(agentInstructionLimit),
    repo: id.optional(),
    role: z.enum(roles).optional(),
    ...runtime.shape,
  }),
  assignments: z
    .array(z.object({ agent: id, role: z.enum(roles), brief: z.string().max(1200) }))
    .max(10),
})
const running = z.object({ current: z.number().int(), job: id })
export const discussionCheckpoint = z
  .object({
    repo: id,
    channel: id,
    root: id,
    team: id.optional(),
    history: z.string().max(24000).optional(),
    channelHistory: z.string().max(12000).optional(),
    thread: threadBrief.optional(),
    askedIn: z.string().regex(validChannel).optional(),
    after: z.uuid().optional(),
    speakers: z.array(speaker).min(1).max(10),
    // Only an explicit null enables an adaptive discussion. Old numeric plans keep their bound.
    limit: z.number().int().min(1).max(10).nullable(),
    turns: z.number().int().nonnegative(),
    previous: z.number().int().optional(),
    attempt: z.uuid(),
    status: z.discriminatedUnion('phase', [
      z.object({ phase: z.literal('admitting'), canceled: z.boolean() }),
      running.extend({ phase: z.literal('watching'), canceled: z.boolean() }),
      z.object({ phase: z.literal('paused') }),
      z.object({ phase: z.literal('uncertain'), requestId: z.uuid().optional() }),
    ]),
  })
  .refine((c) => {
    const unique = new Set(c.speakers.map((s) => s.agent.id))
    return (
      (!c.channelHistory || c.askedIn === c.channel) &&
      (!c.thread ||
        (c.thread.repo === c.repo &&
          c.thread.channel === c.channel &&
          c.root !== c.thread.parent &&
          !c.thread.messages.some((m) => m.id === c.root))) &&
      (!c.after ||
        (c.after !== c.attempt &&
          c.askedIn === c.channel &&
          c.limit === 1 &&
          !!c.thread &&
          (c.thread.messages.length === 1 || c.thread.focus === c.thread.messages.at(-1)?.id))) &&
      unique.size === c.speakers.length &&
      (c.limit === null || c.turns < c.limit) &&
      (c.turns === 0) === (c.previous === undefined) &&
      (c.askedIn !== undefined
        ? c.askedIn === c.channel &&
          !c.team &&
          (c.limit === null
            ? c.speakers.length === 2
            : (c.limit <= 2 || (c.channel !== 'goals' && !c.thread)) &&
              c.speakers.length === c.limit) &&
          c.speakers.every((s) => !s.assignments.length)
        : c.channel.startsWith('@')
          ? c.channel === '@' + c.speakers[0].agent.id &&
            !c.team &&
            c.limit === 1 &&
            c.speakers.length === 1 &&
            !c.speakers[0].assignments.length
          : c.team
            ? c.speakers.length >= 2 &&
              (c.limit === null || (c.limit >= 2 && c.limit <= c.speakers.length))
            : c.speakers.length === 2 && (c.limit === null || [2, 4, 6].includes(c.limit))) &&
      c.speakers.every(
        (s) =>
          (s.agent.repo === undefined || s.agent.repo === c.repo) &&
          s.assignments.every((a) => a.agent === s.agent.id),
      ) &&
      c.speakers.reduce((sum, s) => sum + s.assignments.length, 0) <= 10
    )
  }, 'Invalid discussion order, profile scope or turn budget.')
export type DiscussionCheckpoint = z.infer<typeof discussionCheckpoint>
