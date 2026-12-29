import { z } from 'zod'
import type { ReviewSnapshot, ReviewThread } from '../shared/github.ts'

// Keep GraphQL and its fields fixed. Only variables cross the CLI boundary.
// Keep the original comment and recent replies even on very long discussions.
const query = `query ReviewThreads($owner:String!, $name:String!, $number:Int!, $after:String) {
  repository(owner:$owner,name:$name) {
    nameWithOwner
    pullRequest(number:$number) {
      number headRefOid
      reviewThreads(first:20,after:$after) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          id path line originalLine isResolved isOutdated
          first: comments(first:1) { totalCount nodes { ...Feedback } }
          recent: comments(last:8) { nodes { ...Feedback } }
        }
      }
    }
  }
}
fragment Feedback on PullRequestReviewComment { id author { login } body url }`
const comment = z.object({
  id: z.string().min(1),
  author: z.object({ login: z.string() }).nullable(),
  body: z.string(),
  url: z.string(),
})
const node = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  line: z.number().int().nullable(),
  originalLine: z.number().int().nullable(),
  isResolved: z.boolean(),
  isOutdated: z.boolean(),
  first: z.object({ totalCount: z.number().int().nonnegative(), nodes: z.array(comment).max(1) }),
  recent: z.object({ nodes: z.array(comment).max(8) }),
})
const response = z.object({
  errors: z.array(z.unknown()).max(0).optional(),
  data: z.object({
    repository: z.object({
      nameWithOwner: z.string(),
      pullRequest: z.object({
        number: z.number().int(),
        headRefOid: z.string().regex(/^[a-f0-9]{40}$/),
        reviewThreads: z.object({
          totalCount: z.number().int().nonnegative(),
          pageInfo: z.object({
            hasNextPage: z.boolean(),
            endCursor: z.string().max(2048).nullable(),
          }),
          nodes: z.array(node).max(20),
        }),
      }),
    }),
  }),
})
function normalize(row: z.infer<typeof node>): ReviewThread {
  const comments = new Map([...row.first.nodes, ...row.recent.nodes].map((c) => [c.id, c]))
  return {
    id: row.id,
    path: row.path,
    line: row.line ?? row.originalLine,
    resolved: row.isResolved,
    outdated: row.isOutdated,
    totalComments: row.first.totalCount,
    comments: [...comments.values()].map((c) => ({
      ...c,
      author: c.author?.login || 'Deleted user',
    })),
  }
}

export async function readReviewThreads(
  read: (args: string[]) => Promise<string>,
  repo: string,
  pull: number,
  expectedHead?: string,
): Promise<ReviewSnapshot> {
  const [owner, name] = repo.split('/')
  const threads = new Map<string, ReviewThread>()
  const cursors = new Set<string>()
  let head = expectedHead
  let after: string | undefined
  for (let page = 1; page <= 4; page++) {
    const raw = await read([
      'api',
      'graphql',
      '-f',
      'query=' + query,
      '-f',
      'owner=' + owner,
      '-f',
      'name=' + name,
      '-F',
      'number=' + pull,
      ...(after ? ['-f', 'after=' + after] : []),
    ])
    let parsed: z.infer<typeof response>
    try {
      parsed = response.parse(JSON.parse(raw))
    } catch {
      throw Error('GitHub returned incomplete review data. Check repository access and retry.')
    }
    const { nameWithOwner, pullRequest } = parsed.data.repository
    if (
      nameWithOwner.toLowerCase() !== repo.toLowerCase() ||
      pullRequest.number !== pull ||
      (head && head !== pullRequest.headRefOid)
    )
      throw Error('This pull request changed. Refresh the repository and reload review threads.')
    head = pullRequest.headRefOid
    const { totalCount, nodes, pageInfo } = pullRequest.reviewThreads
    for (const row of nodes) threads.set(row.id, normalize(row))
    if (!pageInfo.hasNextPage || page === 4) {
      return {
        repo,
        pull,
        head,
        total: totalCount,
        threads: [...threads.values()],
        truncated: pageInfo.hasNextPage || threads.size < totalCount,
      }
    }
    const cursor = pageInfo.endCursor
    if (!cursor || cursors.has(cursor))
      throw Error('GitHub returned an invalid review cursor. Reload review threads.')
    cursors.add(cursor)
    after = cursor
  }
  throw Error('Review page limit reached.')
}
