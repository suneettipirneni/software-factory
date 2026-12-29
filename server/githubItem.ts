import { z } from 'zod'
import type { GitHubData, GitHubItemSelector } from '../shared/github.ts'

const number = z.number().int().positive().max(2147483647)
export const itemSelector = z.strictObject({ kind: z.enum(['issues', 'pull']), number })

const text = z.string().regex(/\S/)
const user = z.object({ login: text })
const common = {
  number,
  title: text,
  body: z.string(),
  url: z.string(),
  author: user.nullable(),
  updatedAt: z.iso.datetime(),
  labels: z.array(z.object({ name: text })),
}
const issue = z.object({
  ...common,
  state: z.enum(['OPEN', 'CLOSED']),
  assignees: z.array(user),
})
const pull = z.object({
  ...common,
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  headRefName: text,
  headRefOid: z.string().regex(/^[0-9a-f]{40}$/),
  baseRefName: text,
  isDraft: z.boolean(),
  reviewDecision: z.enum(['', 'APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED']),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
})

export async function readItem(
  read: (args: string[]) => Promise<string>,
  repo: string,
  { kind, number }: GitHubItemSelector,
): Promise<GitHubData> {
  const isPull = kind === 'pull'
  const schema = isPull ? pull : issue
  const raw = await read([
    isPull ? 'pr' : 'issue',
    'view',
    String(number),
    '--repo',
    'github.com/' + repo,
    '--json',
    Object.keys(schema.shape).join(','),
  ])
  let item
  try {
    item = schema.parse(JSON.parse(raw))
  } catch {
    throw Error('Could not verify GitHub item metadata. Refresh the repository and try again.')
  }
  // GitHub shares numbers across issues and PRs. Verify the route as well as the number.
  const route = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/(issues|pull)\/(\d+)$/.exec(item.url)
  if (
    item.number !== number ||
    !route ||
    route[1].toLowerCase() !== repo.toLowerCase() ||
    route[2] !== kind ||
    route[3] !== String(number)
  )
    throw Error('GitHub item changed. Check the repository, item type and number and try again.')
  return {
    repo,
    issues: isPull ? [] : [item],
    pulls: isPull ? [item] : [],
    runs: [],
    unavailable: [],
  }
}
