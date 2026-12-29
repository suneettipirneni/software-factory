import { z } from 'zod'
import type { TeamPost } from './contracts.ts'

// Validate without trimming. The snapshot must match the saved text exactly.
const identifier = z.string().max(180).regex(/\S/)
export const contextLimit = 8000
const message = z.strictObject({
  id: identifier,
  author: z.string().max(120),
  excerptStart: z.number().int().nonnegative().optional(),
  body: z.string().max(contextLimit).regex(/\S/),
  created: z.number().finite(),
})

export const goalSource = z
  .strictObject({
    channel: identifier,
    root: identifier,
    selected: identifier,
    messages: z.array(message).min(1).max(12),
  })
  .superRefine(({ selected, messages }, ctx) => {
    const ids = new Set(messages.map((row) => row.id))
    if (ids.size !== messages.length)
      ctx.addIssue({
        code: 'custom',
        path: ['messages'],
        message: 'Choose each message only once.',
      })
    if (!ids.has(selected))
      ctx.addIssue({ code: 'custom', path: ['selected'], message: 'Include the selected message.' })
    if (messages.reduce((total, row) => total + row.body.length, 0) > contextLimit)
      ctx.addIssue({
        code: 'custom',
        path: ['messages'],
        message: 'Choose up to 8,000 characters of Team messages.',
      })
  })

export type GoalSource = z.infer<typeof goalSource>

const stale = 'This Team thread changed. Reopen the thread and select the messages again.'

export function assertGoalSource(source: GoalSource, repo: string, posts: TeamPost[]): void {
  const { root, channel, messages } = goalSource.parse(source)
  // Resolve only the referenced IDs, but count collisions across every channel
  // in the project, including assignment records. Later replies are irrelevant.
  const referenced = new Set([root, ...messages.map((row) => row.id)])
  const saved = new Map<string, TeamPost>()
  for (const post of posts) {
    if (post.repo !== repo || !referenced.has(post.id)) continue
    if (saved.has(post.id) || post.channel !== channel || post.assignment) throw Error(stale)
    if (post.id === root ? post.parent !== undefined : post.parent !== root) throw Error(stale)
    saved.set(post.id, post)
  }
  if (!saved.has(root)) throw Error(stale)
  for (const row of messages) {
    const post = saved.get(row.id)
    if (
      !post ||
      post.author !== row.author ||
      (row.excerptStart === undefined
        ? post.body !== row.body
        : post.body.slice(row.excerptStart, row.excerptStart + row.body.length) !== row.body) ||
      post.created !== row.created
    )
      throw Error(stale)
  }
}
