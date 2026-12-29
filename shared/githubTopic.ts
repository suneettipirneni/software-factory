import { z } from 'zod'
import type { WorkItem } from './github.ts'

const repository = z
  .string()
  .regex(/^[a-zA-Z0-9][\w-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/)
  .refine((repo) => !['.', '..'].includes(repo.split('/')[1]))
const title = z
  .string()
  .min(1)
  .max(256)
  .regex(/\S/)
  .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value))
export const githubTopic = z
  .strictObject({
    repo: repository,
    kind: z.enum(['issues', 'pull']),
    number: z.int().positive().max(2147483647),
    title,
    updatedAt: z.iso.datetime({ offset: true }),
    head: z
      .string()
      .regex(/^[a-f0-9]{40}$/i)
      .optional(),
  })
  .refine((topic) => (topic.kind === 'pull') === (topic.head !== undefined))
export type GitHubTopic = z.infer<typeof githubTopic>

export function topicUrl(topic: GitHubTopic): string {
  return `https://github.com/${topic.repo}/${topic.kind}/${topic.number}`
}

export function topicFor(
  repo: string,
  kind: GitHubTopic['kind'],
  item: WorkItem,
): GitHubTopic | undefined {
  if (typeof item?.title !== 'string' || typeof item.url !== 'string') return
  // Match the literal canonical route, without URL normalization accepting
  // credentials, dot segments, redirects or encoded separators.
  const parsed = githubTopic.safeParse({
    repo,
    kind,
    number: item.number,
    updatedAt: item.updatedAt,
    title: item.title
      .trim()
      .slice(0, 256)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd(),
    ...(item.headRefOid !== undefined && { head: item.headRefOid }),
  })
  if (!parsed.success) return
  const expected = topicUrl(parsed.data)
  if (!/^[\x21-\x7e]+$/.test(item.url) || item.url.toLowerCase() !== expected.toLowerCase()) return
  return parsed.data
}

// A Team root also has to fit the 180-character goal source key. FNV-1a
// over the complete tuple keeps long checkout names distinct without
// truncating user input. This is a local record key, never authorization.
export function topicId(project: string, topic: GitHubTopic): string {
  const identity = JSON.stringify([project, topic.repo.toLowerCase(), topic.kind, topic.number])
  let hash = 0x6c62272e07bb014262b821756295c58dn
  for (const byte of new TextEncoder().encode(identity))
    hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * 0x1000000000000000000013bn)
  return 'gh-' + hash.toString(16).padStart(32, '0')
}
