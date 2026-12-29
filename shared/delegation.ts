import { z } from 'zod'
import type { TeamPost } from './contracts.ts'

const limit = 2500
const key = z.string().max(512).regex(/\S/)
export const delegation = z.strictObject({
  kind: z.enum(['post', 'activity']),
  repo: key,
  channel: key.max(180),
  root: key,
  selected: key,
  author: key.max(120),
  created: z.number().finite(),
  excerpt: z
    .string()
    .max(limit)
    .regex(/\S/)
    .refine((text) => !/\p{Cs}/u.test(text)),
  task: z.int().optional(),
})
export type Delegation = z.infer<typeof delegation>

function excerpt(body: string) {
  // Live feed text may itself have been sliced in the middle of a surrogate pair.
  return body
    .slice(0, limit)
    .replace(/[\uD800-\uDBFF]$/, '')
    .replace(/\p{Cs}/gu, '�')
}

// Both kinds need unambiguous feed rows for navigation. A saved post also
// requires ordinary records at both ends, even if an assignment has the same ID.
function resolve(value: Delegation, rows: TeamPost[]): TeamPost | undefined {
  let root: TeamPost | undefined
  let selected: TeamPost | undefined
  for (const row of rows) {
    if (row.repo !== value.repo || (row.id !== value.root && row.id !== value.selected)) continue
    if (row.channel !== value.channel || (value.kind === 'post' && row.assignment)) return
    if (row.id === value.root) {
      if (root || row.parent !== undefined) return
      root = row
    }
    if (row.id === value.selected) {
      if (selected || (row.id !== value.root && row.parent !== value.root)) return
      selected = row
    }
  }
  if (
    root &&
    selected &&
    selected.author === value.author &&
    selected.created === value.created &&
    selected.task === value.task &&
    excerpt(selected.body) === value.excerpt
  )
    return selected
}

export function delegationFrom(p: TeamPost, posts: TeamPost[]): Delegation {
  const value = delegation.parse({
    kind: 'post',
    repo: p.repo,
    channel: p.channel,
    root: p.parent ?? p.id,
    selected: p.id,
    author: p.author,
    created: p.created,
    excerpt: excerpt(p.body),
    ...(p.task !== undefined && { task: p.task }),
  })
  // Compare the full text while available. Only the excerpt survives in history.
  if (!p.assignment && p.parent !== p.id && resolve(value, posts)?.body === p.body) return value
  return { ...value, kind: 'activity' }
}

export function assertDelegation(value: Delegation, repo: string, posts: TeamPost[]): void {
  const source = delegation.parse(value)
  if (source.repo !== repo) throw Error('This delegation belongs to a different project.')
  if (source.kind === 'post' && !resolve(source, posts))
    throw Error('The Team message changed. Reopen the thread and select the message again.')
}

export function delegationMatches(value: Delegation, rows: TeamPost[]): boolean {
  const source = delegation.safeParse(value)
  return source.success && !!resolve(source.data, rows)
}
