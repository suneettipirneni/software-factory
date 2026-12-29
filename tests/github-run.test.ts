import assert from 'node:assert/strict'
import test from 'node:test'
import { githubRequest, githubWithCli } from '../server/github.ts'
import { changedRun } from '../shared/github.ts'

const repo = 'Org/Web'
const run = 17123456789
const attempt = 4
const head = 'a'.repeat(40)
const endpoint = 'repos/Org/Web/actions/runs/' + run
const url = 'https://github.com/org/web/actions/runs/' + run
const current = {
  id: run,
  run_attempt: attempt,
  head_sha: head,
  html_url: url,
  name: 'Build',
  status: 'completed',
  conclusion: 'failure',
  head_branch: 'fix/tests',
  logs_url: 'private',
  artifacts_url: 'private',
  jobs: [{ token: 'private' }],
}
const query = { repo, workflow: { run, attempt } }

// Only a single, repository-qualified metadata GET can succeed. Neither a
// host gh installation nor any credentials are available to this subprocess.
const script = `
const expected = ['api','--method','GET',process.env.ENDPOINT,'--jq',
  '{id,head_sha,run_attempt,html_url,name,status,conclusion,head_branch}']
if (JSON.stringify(process.argv.slice(1)) !== JSON.stringify(expected) ||
    process.env.GH_HOST !== 'github.com' || process.env.GH_PROMPT_DISABLED !== '1' ||
    !process.env.REPLY) {
  console.error('private CLI diagnostic')
  process.exit(1)
}
process.stdout.write(process.env.REPLY)
`
function request(body: unknown, reply: unknown = current) {
  return githubWithCli(process.cwd(), body, {
    file: process.execPath,
    prefix: ['-e', script, '--'],
    env: { ENDPOINT: endpoint, REPLY: typeof reply === 'string' ? reply : JSON.stringify(reply) },
  })
}

test('workflow requires a repository and rejects nonexclusive or malformed selectors', () => {
  for (const body of [query, { repo, workflow: { run } }])
    assert.deepEqual(githubRequest.parse(body), body)
  for (const bad of [
    { repo: undefined },
    { repo: '../web' },
    { item: { kind: 'issues', number: 1 } },
    { pull: 1 },
    { checks: 1 },
    { reviews: 1 },
    { head },
    { run, attempt, head },
    { attempt },
    { run },
    { workflow: {} },
    { workflow: { run, logs: true } },
    { workflow: { run, head } },
    ...[0, -1, 1.5, 2 ** 53, '12', null].flatMap((value) => [
      { workflow: { run: value } },
      { workflow: { run, attempt: value } },
    ]),
  ])
    assert.equal(githubRequest.safeParse({ ...query, ...bad }).success, false, JSON.stringify(bad))
})

test('one exact metadata GET returns only the requested run and accepts repository casing', async () => {
  const item = {
    repo,
    run,
    attempt,
    head,
    headBranch: 'fix/tests',
    name: 'Build',
    status: 'completed',
    conclusion: 'failure',
  }
  assert.deepEqual(await request(query), {
    repo,
    runs: [item],
    issues: [],
    pulls: [],
    unavailable: [],
  })
  const latest = await request(
    { repo, workflow: { run } },
    { ...current, run_attempt: 5, head_branch: null, status: 'in_progress', conclusion: null },
  )
  assert.deepEqual(latest, {
    repo,
    runs: [{ ...item, attempt: 5, status: 'in_progress', conclusion: '', headBranch: '' }],
    issues: [],
    pulls: [],
    unavailable: [],
  })
})

test('reruns, different IDs, other repositories and noncanonical links reject without fallback', async () => {
  for (const change of [
    { run_attempt: 5 },
    { run_attempt: 3 },
    { id: run + 1 },
    ...[
      url.replace('/org/', '/another/'),
      url + '/attempts/4',
      url + '?view=logs',
      url.replace('github.com', 'example.com'),
      url.replace('/actions/', '/Actions/'),
      url.replace('github.com', 'GITHUB.COM'),
      url + '0',
    ].map((html_url) => ({ html_url })),
  ])
    await assert.rejects(request(query, { ...current, ...change }), { message: changedRun })
})

test('invalid identity fields and CLI failures never expose raw responses or diagnostics', async () => {
  for (const reply of [
    'private malformed JSON',
    { ...current, head_sha: head.slice(0, 39) },
    { ...current, head_sha: 'z'.repeat(40) },
    { ...current, run_attempt: 0 },
    { ...current, run_attempt: undefined },
    { ...current, id: 'private' },
  ])
    await assert.rejects(request(query, reply), {
      message: 'GitHub returned incomplete workflow metadata. Refresh the repository.',
    })
  await assert.rejects(request(query, ''), {
    message:
      'GitHub could not load this view. Check gh auth status, repository access and response size.',
  })
})
