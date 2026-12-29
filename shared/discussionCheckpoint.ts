import { validChannel } from './branchDiscussion.ts'
import { z } from 'zod'
import { roles, agentInstructionLimit } from './pipelines.ts'
import { runtime } from './models.ts'

const id = z.string().min(1).max(300)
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
    askedIn: z.string().regex(validChannel).optional(),
    speakers: z.array(speaker).min(1).max(10),
    limit: z.number().int().min(1).max(10),
    turns: z.number().int().min(0).max(9),
    previous: z.number().int().optional(),
    attempt: z.uuid(),
    status: z.discriminatedUnion('phase', [
      z.object({ phase: z.literal('admitting'), canceled: z.boolean() }),
      running.extend({ phase: z.literal('watching'), canceled: z.boolean() }),
      z.object({ phase: z.enum(['paused', 'uncertain']) }),
    ]),
  })
  .refine((c) => {
    const unique = new Set(c.speakers.map((s) => s.agent.id))
    return (
      unique.size === c.speakers.length &&
      c.turns < c.limit &&
      (c.turns === 0) === (c.previous === undefined) &&
      (c.askedIn !== undefined
        ? c.askedIn === c.channel &&
          !c.team &&
          c.limit <= 2 &&
          c.speakers.length === c.limit &&
          c.speakers.every((s) => !s.assignments.length)
        : c.channel.startsWith('@')
          ? c.channel === '@' + c.speakers[0].agent.id &&
            !c.team &&
            c.limit === 1 &&
            c.speakers.length === 1 &&
            !c.speakers[0].assignments.length
          : c.team
            ? c.limit >= 2 && c.limit <= c.speakers.length
            : c.speakers.length === 2 && [2, 4, 6].includes(c.limit)) &&
      c.speakers.every(
        (s) =>
          (s.agent.repo === undefined || s.agent.repo === c.repo) &&
          s.assignments.every((a) => a.agent === s.agent.id),
      ) &&
      c.speakers.reduce((sum, s) => sum + s.assignments.length, 0) <= 10
    )
  }, 'Invalid discussion order, profile scope or turn budget.')
export type DiscussionCheckpoint = z.infer<typeof discussionCheckpoint>
