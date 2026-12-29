import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { githubWithCli } from '../server/github.ts'

// Run via the current Node binary even on Windows. Every fixture reads its own
// response table relative to the child cwd, with no shell or inherited credentials.
const script = `
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync('calls.jsonl', JSON.stringify(args) + '\\n')
const env = process.env
if (env.GH_PROMPT_DISABLED !== '1' || env.GH_HOST !== 'github.com' ||
    env.GH_NO_UPDATE_NOTIFIER !== '1' || env.GH_PAGER !== 'cat' ||
    env.GH_TOKEN || env.GITHUB_TOKEN) process.exit(2)
const replies = JSON.parse(fs.readFileSync('replies.json', 'utf8'))
const reply = replies[args.slice(0, 2).join(' ')]
if (reply === undefined) {
  console.error('private CLI diagnostic')
  process.exit(1)
}
process.stdout.write(typeof reply === 'string' ? reply : JSON.stringify(reply))
`

async function checkout(t: TestContext, replies: Record<string, unknown>) {
  const cwd = await mkdtemp(join(tmpdir(), 'factory gh '))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const file = join(cwd, 'fake gh.cjs')
  await writeFile(file, script)
  await writeFile(join(cwd, 'replies.json'), JSON.stringify(replies))
  return {
    request: (body: unknown) =>
      githubWithCli(cwd, body, { file: process.execPath, prefix: [file], env: {} }),
    async calls() {
      const log = await readFile(join(cwd, 'calls.jsonl'), 'utf8')
      return log
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as string[])
    },
  }
}

const repo = 'org/web'
const common = {
  number: 29,
  title: 'Fix tests',
  body: '',
  author: null,
  updatedAt: '2026-01-01T00:00:00Z',
  labels: [],
}
const issue = {
  ...common,
  url: 'https://github.com/org/web/issues/29',
  state: 'CLOSED',
  assignees: [],
}
const pull = {
  ...common,
  url: 'https://github.com/org/web/pull/29',
  state: 'MERGED',
  headRefName: 'fix',
  headRefOid: 'a'.repeat(40),
  baseRefName: 'main',
  isDraft: false,
  reviewDecision: 'APPROVED',
  additions: 2,
  deletions: 1,
}
const selector = ['--repo', 'github.com/org/web']
const issueQuery = { repo, item: { kind: 'issues', number: 29 } }
const pullQuery = { repo, item: { kind: 'pull', number: 29 } }

test('parallel exact reads use their own checkout and a single scoped CLI view each', async (t) => {
  const a = await checkout(t, { 'issue view': issue })
  const b = await checkout(t, { 'pr view': pull })
  const [closed, merged] = await Promise.all([a.request(issueQuery), b.request(pullQuery)])
  assert.deepEqual(closed, { repo, issues: [issue], pulls: [], runs: [], unavailable: [] })
  assert.deepEqual(merged, { repo, issues: [], pulls: [pull], runs: [], unavailable: [] })
  for (const [fixture, command, item] of [
    [a, 'issue', issue],
    [b, 'pr', pull],
  ] as const) {
    const calls = await fixture.calls()
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].slice(0, -1), [command, 'view', '29', ...selector, '--json'])
    assert.deepEqual(calls[0].at(-1)?.split(',').sort(), Object.keys(item).sort())
  }
})

test('wrong kind and nonzero CLI exit reject without fallback, leaking stderr or overriding the CLI', async (t) => {
  const fixture = await checkout(t, { 'issue view': { ...issue, url: pull.url } })
  await assert.rejects(fixture.request({ ...issueQuery, cli: { file: 'ignored' } }), {
    name: 'ZodError',
  })
  await assert.rejects(fixture.request(issueQuery), /GitHub item changed/)
  await assert.rejects(fixture.request(pullQuery), {
    message:
      'GitHub could not load this view. Check gh auth status, repository access and response size.',
  })
  assert.deepEqual(
    (await fixture.calls()).map((args) => args.slice(0, 2)),
    [
      ['issue', 'view'],
      ['pr', 'view'],
    ],
  )
})

test('default listing resolves the checkout remote before parallel issue, pull and workflow lists', async (t) => {
  const fixture = await checkout(t, {
    'repo view': repo + '\n',
    'issue list': [common],
    'pr list': [],
    'run list': [],
  })
  assert.deepEqual(await fixture.request({}), {
    repo,
    issues: [common],
    pulls: [],
    runs: [],
    unavailable: [],
  })
  const [discover, ...lists] = await fixture.calls()
  assert.deepEqual(discover, ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])
  const fields = 'number,title,body,url,author,updatedAt,labels'
  assert.deepEqual(lists.sort(), [
    ['issue', 'list', ...selector, '--limit', '35', '--json', fields + ',assignees'],
    [
      'pr',
      'list',
      ...selector,
      '--limit',
      '35',
      '--json',
      fields + ',headRefName,headRefOid,baseRefName,isDraft,reviewDecision,additions,deletions',
    ],
    [
      'run',
      'list',
      ...selector,
      '--limit',
      '12',
      '--json',
      'databaseId,headSha,attempt,name,status,conclusion,url,headBranch',
    ],
  ])
})
