import assert from 'node:assert/strict'
import test from 'node:test'
import { githubRequest, readChecks } from '../server/github.ts'
import { checkHandoff, checksQuery } from '../src/workspace/githubChecks.ts'
import { readTransition, type GitHubRead } from '../src/workspace/githubWorkflow.ts'
import type { CheckResult } from '../shared/github.ts'

const repo = 'org/web',
  item = { number: 19, headRefOid: 'a'.repeat(40) }
const query = checksQuery(repo, item)
const result = {
  ...item,
  url: 'https://github.com/Org/Web/pull/19',
  statusCheckRollup: [{ context: 'test', state: 'FAILURE' }],
}
const failures: CheckResult[] = [{ name: 'test', state: 'FAILURE', result: 'failed' }]
test('one PR read pins repository, number and head alongside the rollup, preserving the array contract', async () => {
  assert.deepEqual(query, { repo, checks: 19, head: item.headRefOid })
  assert.ok(githubRequest.safeParse(query).success)
  for (const invalid of [{ head: 'abc' }, { reviews: 19 }, { pull: 19 }, { attempt: 2 }])
    assert.ok(!githubRequest.safeParse({ ...query, ...invalid }).success)
  const calls: string[][] = []
  const rows = await readChecks(
    async (args) => {
      calls.push(args)
      return JSON.stringify(result)
    },
    repo,
    item.number,
    item.headRefOid,
  )
  assert.deepEqual(calls, [
    [
      'pr',
      'view',
      '19',
      '--repo',
      'github.com/org/web',
      '--json',
      'number,url,headRefOid,statusCheckRollup',
    ],
  ])
  assert.deepEqual(rows, failures)
  assert.deepEqual(
    await readChecks(async () => JSON.stringify(result), repo, item.number),
    failures,
  )
})
test('checks reject wrong PR, repository, head and incomplete metadata with recovery guidance', async () => {
  for (const changed of [
    { url: 'https://github.com/org/fork/pull/19' },
    { url: result.url + '0' },
    { number: 20 },
    { headRefOid: 'b'.repeat(40) },
    { headRefOid: undefined },
    { statusCheckRollup: undefined },
  ]) {
    await assert.rejects(
      readChecks(async () => JSON.stringify({ ...result, ...changed }), repo, 19, item.headRefOid),
      /Refresh the repository and reload checks/,
    )
  }
})
test('only a current verification with unchanged failures opens the scoped Tester draft', () => {
  const read = readTransition<CheckResult[]>
  const ready: GitHubRead<CheckResult[]> = { phase: 'ready', version: 1, query, data: failures }
  const pending = read(ready, { type: 'load', query, keepPrevious: true })
  const action = checkHandoff(pending, failures, repo, item)
  assert.equal(action.phase, 'verified')
  assert.equal(action.draft.profile, 'Tester')
  assert.ok(action.draft.instructions?.includes(item.headRefOid))
  assert.ok(action.draft.instructions?.includes('https://github.com/org/web/pull/19'))
  assert.equal(checkHandoff(pending, [], repo, item).phase, 'changed')
  assert.equal(
    checkHandoff(pending, [{ ...failures[0], name: 'lint' }], repo, item).phase,
    'changed',
  )
  assert.equal(checkHandoff(pending, failures, 'org/fork', item).phase, 'ignored')
  assert.equal(checkHandoff(pending, failures, repo, { ...item, number: 20 }).phase, 'ignored')
  assert.equal(
    checkHandoff(pending, failures, repo, { ...item, headRefOid: 'b'.repeat(40) }).phase,
    'ignored',
  )
  const error = read(pending, { type: 'failed', version: pending.version, error: 'changed' })
  const retry = read(error, { type: 'load', query })
  assert.equal(read(retry, { type: 'received', version: pending.version, data: failures }), retry)
  for (const state of [ready, error, retry, read(pending, { type: 'reset' })])
    assert.equal(checkHandoff(state, failures, repo, item).phase, 'ignored')
})
