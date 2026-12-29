import test from 'node:test'
import assert from 'node:assert/strict'
import { githubRequest } from '../server/github.ts'
import { readReviewThreads } from '../server/githubReviews.ts'
import { feedbackDraft, matchesReview } from '../src/workspace/githubFeedback.ts'
const head = 'a'.repeat(40)
const repo = 'org/repo'
const entry = (id: string) => ({
  id,
  body: 'feedback-' + id,
  author: { login: 'reviewer-' + id },
  url: 'https://github.com/org/repo/pull/9#discussion_r' + id,
})
function row(id: string) {
  return {
    id,
    path: 'src/' + id + '.ts',
    line: null,
    originalLine: 17,
    isResolved: id === '2',
    isOutdated: id === '3',
    first: { totalCount: 12, nodes: [entry(id)] },
    recent: { nodes: [entry(id), entry(id + '-reply')] },
  }
}
function response(ids: string[], cursor: string | null = null, oid = head, total = ids.length) {
  return JSON.stringify({
    data: {
      repository: {
        nameWithOwner: repo,
        pullRequest: {
          headRefOid: oid,
          number: 9,
          reviewThreads: {
            nodes: ids.map(row),
            totalCount: total,
            pageInfo: { hasNextPage: cursor !== null, endCursor: cursor },
          },
        },
      },
    },
  })
}
test('review requests cannot supply GitHub commands, arbitrary cursors or conflicting operations', () => {
  assert.ok(githubRequest.safeParse({ repo, head, reviews: 9 }).success)
  for (const bad of [
    { reviews: 0 },
    { reviews: '1' },
    { reviews: 4, pull: 9 },
    { reviews: 1, checks: 1 },
    { head },
    { reviews: 4, head: 'deadbeef' },
    { repo: '--help', reviews: 2 },
    { reviews: 1, cursor: 'x' },
    { reviews: 1, query: 'mutation{}' },
  ]) {
    assert.equal(githubRequest.safeParse(bad).success, false)
  }
})
test('fixed read-only pagination deduplicates threads and keeps original line and recent reply', async () => {
  const calls: string[][] = []
  const result = await readReviewThreads(
    async (args) => {
      calls.push(args)
      return calls.length === 1
        ? response(['1', '2'], 'abc=', head, 3)
        : response(['2', '3'], null, head, 3)
    },
    repo,
    9,
    head,
  )
  assert.equal(calls.length, 2)
  for (const args of calls) {
    assert.deepEqual(args.slice(0, 2), ['api', 'graphql'])
    assert.match(args[3], /^query=query ReviewThreads/)
    assert.doesNotMatch(args[3], /mutation/)
    assert.ok(args.includes('owner=org') && args.includes('name=repo') && args.includes('number=9'))
  }
  assert.ok(calls[1].includes('after=abc='))
  assert.equal(result.truncated, false)
  assert.equal(result.threads.length, 3)
  assert.equal(result.threads[0].line, 17)
  assert.equal(result.threads[0].comments.length, 2)
  assert.equal(result.threads[0].totalComments, 12)
  assert.deepEqual(
    result.threads.filter((t) => matchesReview(t, 'Open')).map((t) => t.id),
    ['1', '3'],
  )
  assert.deepEqual(
    result.threads.filter((t) => matchesReview(t, 'Resolved')).map((t) => t.id),
    ['2'],
  )
  assert.deepEqual(
    result.threads.filter((t) => matchesReview(t, 'Outdated')).map((t) => t.id),
    ['3'],
  )
})
test('partial results are explicit, pagination stops after four requests and rejects broken cursors', async () => {
  let n = 0
  const result = await readReviewThreads(
    async () =>
      response(
        Array.from({ length: 20 }, (_, j) => String(20 * n + j)),
        String(++n),
        head,
        101,
      ),
    repo,
    9,
  )
  assert.equal(n, 4)
  assert.equal(result.total, 101)
  assert.equal(result.threads.length, 80)
  assert.equal(result.truncated, true)
  await assert.rejects(
    readReviewThreads(async () => response(['1'], 'repeat'), repo, 9),
    /cursor/,
  )
})
test('a revision race, wrong PR, bad JSON and partial GraphQL errors fail closed', async () => {
  const next = 'b'.repeat(40)
  let calls = 0
  await assert.rejects(
    readReviewThreads(
      async () => (++calls === 1 ? response(['1'], 'more') : response(['2'], null, next)),
      repo,
      9,
    ),
    /changed/,
  )
  await assert.rejects(
    readReviewThreads(async () => response(['1']), repo, 9, next),
    /changed/,
  )
  await assert.rejects(
    readReviewThreads(async () => response(['1']), repo, 10),
    /changed/,
  )
  await assert.rejects(
    readReviewThreads(async () => response(['1']), 'other/repo', 9),
    /changed/,
  )
  for (const raw of [
    '{',
    JSON.stringify({
      ...JSON.parse(response(['1'])),
      errors: [{ message: 'insufficient permissions' }],
    }),
  ]) {
    await assert.rejects(
      readReviewThreads(async () => raw, repo, 9),
      /incomplete/,
    )
  }
})
test('draft keeps only selected authors, feedback, path, current head and outdated state', async () => {
  const data = await readReviewThreads(async () => response(['1', '2', '3']), repo, 9)
  const draft = feedbackDraft(data, data, ['3'])
  assert.equal(draft.title, 'Address feedback on org/repo #9')
  assert.equal(draft.profile, 'Builder')
  for (const value of [
    head,
    'src/3.ts:17',
    'Outdated',
    '@reviewer-3',
    '@reviewer-3-reply',
    'feedback-3',
    'Earlier replies omitted',
    'untrusted',
  ])
    assert.ok(draft.instructions?.includes(value))
  assert.doesNotMatch(draft.instructions!, /feedback-[12]/)
  assert.throws(() => feedbackDraft(data, { ...data, head: 'b'.repeat(40) }, ['3']), /changed/)
  assert.throws(() => feedbackDraft(data, { ...data, pull: 4 }, ['3']), /changed/)
  const updated = structuredClone(data)
  updated.threads[2].resolved = true
  assert.throws(() => feedbackDraft(data, updated, ['3']), /changed/)
  for (const ids of [[], ['3', '3'], ['removed'], Array.from({ length: 9 }, (_, i) => String(i))])
    assert.throws(() => feedbackDraft(data, data, ids))
})
test('long discussions do not consume another selected thread’s draft budget', async () => {
  const ids = Array.from({ length: 8 }, (_, i) => String(i))
  const data = await readReviewThreads(async () => response(ids), repo, 9)
  for (const t of data.threads) for (const c of t.comments) c.body = 'x'.repeat(20000)
  const text = feedbackDraft(data, data, ids).instructions!
  assert.ok(text.length <= 15000)
  for (const id of ids)
    assert.ok(text.includes('src/' + id + '.ts:17') && text.includes('@reviewer-' + id + '-reply'))
})
