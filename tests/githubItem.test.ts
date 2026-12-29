import assert from 'node:assert/strict'
import test from 'node:test'
import { githubRequest } from '../server/github.ts'
import { readItem } from '../server/githubItem.ts'

const repo = 'org/web'
const issues = { kind: 'issues', number: 44 } as const
const pull = { kind: 'pull', number: 44 } as const
const common = {
  number: 44,
  title: 'Fix layout',
  body: '',
  labels: [{ name: 'bug' }],
  author: null,
  updatedAt: '2026-01-01T00:00:00Z',
}
const issue = {
  ...common,
  state: 'CLOSED',
  url: 'https://github.com/Org/Web/issues/44',
  assignees: [{ login: 'alice' }],
}
const pr = {
  ...common,
  state: 'MERGED',
  url: 'https://github.com/Org/Web/pull/44',
  headRefName: 'feature',
  headRefOid: 'a'.repeat(40),
  baseRefName: 'main',
  isDraft: false,
  reviewDecision: '',
  additions: 1,
  deletions: 0,
}

test('exact requests require repository, kind and number and exclude every other selector', () => {
  for (const input of [{}, { repo }, { repo, item: issues }, { repo, item: pull }])
    assert.deepEqual(githubRequest.parse(input), input)
  for (const other of [
    { repo: undefined },
    { repo: '../web' },
    { checks: 44 },
    { reviews: 44 },
    { pull: 44 },
    { head: pr.headRefOid },
    { attempt: 1 },
    { run: 1, head: pr.headRefOid, attempt: 1 },
    { item: { ...issues, kind: 'issue' } },
    { item: { ...issues, repo } },
    ...[0, -1, 1.1, '44', 2147483648].map((number) => ({ item: { ...pull, number } })),
  ])
    assert.equal(githubRequest.safeParse({ repo, item: issues, ...other }).success, false)
})

test('each exact lookup makes a single scoped view call and returns only the verified item', async () => {
  for (const [selector, raw] of [
    [issues, issue],
    [pull, pr],
  ] as const) {
    const isPull = selector.kind === 'pull'
    for (const state of isPull ? ['OPEN', 'CLOSED', 'MERGED'] : ['OPEN', 'CLOSED']) {
      const item = { ...raw, state }
      const calls: string[][] = []
      const result = await readItem(
        async (args) => {
          calls.push(args)
          return JSON.stringify({ ...item, extra: 'ignored' })
        },
        repo,
        selector,
      )
      assert.equal(calls.length, 1)
      assert.deepEqual(calls[0].slice(0, -1), [
        isPull ? 'pr' : 'issue',
        'view',
        '44',
        '--repo',
        'github.com/org/web',
        '--json',
      ])
      assert.deepEqual(calls[0].at(-1)?.split(',').sort(), Object.keys(item).sort())
      assert.deepEqual(result, {
        repo,
        issues: isPull ? [] : [item],
        pulls: isPull ? [item] : [],
        runs: [],
        unavailable: [],
      })
    }
  }
})

test('wrong kind, redirected repository, incorrect number and noncanonical URLs fail closed', async () => {
  for (const [selector, raw] of [
    [issues, issue],
    [pull, pr],
  ] as const)
    for (const change of [
      { number: 45 },
      { url: raw.url + '0' },
      { url: raw.url + '?tab=1' },
      { url: raw.url.replace(selector.kind, selector.kind.toUpperCase()) },
      { url: raw.url.replace('/44', '/044') },
      { url: raw.url.replace('Org/Web', 'Org/Fork') },
      { url: raw.url.replace('github.com', 'example.org') },
      { url: raw.url.replace('https:', 'http:') },
      { url: selector.kind === 'issues' ? pr.url : issue.url },
    ])
      await assert.rejects(
        readItem(async () => JSON.stringify({ ...raw, ...change }), repo, selector),
        /GitHub item changed/,
      )
})

test('rejects incomplete and malformed responses without leaking payload or caching the failed read', async () => {
  for (const [selector, raw] of [
    [issues, issue],
    [pull, pr],
  ] as const) {
    const specific =
      selector.kind === 'issues'
        ? [{ state: 'MERGED' }, { assignees: [{}] }]
        : [
            { headRefOid: 'a'.repeat(39) },
            { headRefOid: 'z'.repeat(40) },
            { additions: -1 },
            { isDraft: 'false' },
          ]
    for (const change of [
      ...Object.keys(raw).map((field) => ({ [field]: undefined })),
      { state: 'UNKNOWN' },
      { updatedAt: 'today' },
      { author: {} },
      { labels: [null] },
      { body: 1 },
      ...specific,
    ])
      await assert.rejects(
        readItem(async () => JSON.stringify({ ...raw, ...change }), repo, selector),
        /verify GitHub item metadata/,
      )
  }
  await assert.rejects(
    readItem(async () => 'private', repo, issues),
    { message: /^Could not verify GitHub item metadata\. Refresh the repository and try again\.$/ },
  )
  await assert.rejects(
    readItem(
      async () => {
        throw Error('CLI unavailable')
      },
      repo,
      issues,
    ),
    /CLI unavailable/,
  )
  assert.deepEqual((await readItem(async () => JSON.stringify(issue), repo, issues)).issues, [
    issue,
  ])
})
