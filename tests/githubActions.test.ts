import test from 'node:test'
import assert from 'node:assert/strict'
import { githubRequest } from '../server/github.ts'
import { listRuns, readJobs } from '../server/githubActions.ts'
import { runSource, changedRun, type WorkflowSnapshot } from '../shared/github.ts'
import {
  investigationDraft,
  jobTransition,
  type JobState,
} from '../src/workspace/githubFailures.ts'

const id = { repo: 'org/web', head: 'a'.repeat(40), run: 17123456789, attempt: 3 }
const url = runSource(id)
const status = { name: 'CI', status: 'completed', conclusion: 'failure' }
const run = { ...id, ...status, headBranch: 'feature' }
const current = { id: id.run, html_url: url, run_attempt: id.attempt, head_sha: id.head }
function job(n: number, conclusion = 'failure') {
  return {
    ...status,
    ...current,
    id: n,
    name: 'job-' + n,
    conclusion,
    html_url: url + '/job/' + n,
    run_id: id.run,
    steps: [
      { ...status, number: 1, name: 'setup', conclusion: 'success' },
      { ...status, number: 2, name: 'build-' + n, conclusion },
    ],
    logs_url: 'private',
    credentials: 'fixturePrivateValue',
  }
}
const page = { total_count: 3, jobs: [job(11), job(12, 'success'), job(13, 'timed_out')] }
function read(jobs: unknown = page, latest: unknown = current) {
  return readJobs(async (args) => JSON.stringify(args[3].includes('/jobs?') ? jobs : latest), id)
}
test('Actions requests require a repository, head, attempt and a single safe run selector', () => {
  assert.ok(githubRequest.safeParse(id).success)
  for (const changes of [
    { repo: undefined },
    { repo: '../web' },
    { attempt: undefined },
    { head: undefined },
    { attempt: -1 },
    { run: 0 },
    { run: '123' },
    { run: 2 ** 54 },
    { checks: 1 },
    { reviews: 1 },
    { pull: 1 },
    { logs: true },
    { run: undefined, head: undefined },
  ]) {
    assert.equal(githubRequest.safeParse({ ...id, ...changes }).success, false)
  }
})
test('bounded metadata reads use exact attempt GET then verify latest; raw fields are discarded', async () => {
  const calls: string[][] = []
  const list = await listRuns(async (args) => {
    assert.ok(args.includes('12'))
    return JSON.stringify([
      {
        ...status,
        databaseId: id.run,
        headSha: id.head,
        attempt: id.attempt,
        url,
        headBranch: run.headBranch,
        token: 'secret',
      },
    ])
  }, id.repo)
  assert.deepEqual(list, [run])
  const data = await readJobs(async (args) => {
    calls.push(args)
    return JSON.stringify(
      calls.length === 1
        ? {
            total_count: 80,
            jobs: [
              {
                ...job(1),
                steps: Array.from({ length: 55 }, (_, i) => ({
                  ...status,
                  conclusion: i === 54 ? 'failure' : 'success',
                  number: i + 1,
                })),
              },
            ],
          }
        : current,
    )
  }, id)
  const base = 'repos/org/web/actions/runs/' + id.run
  assert.deepEqual(
    calls.map((c) => c[3]),
    [base + '/attempts/3/jobs?per_page=50', base],
  )
  for (const args of calls) {
    assert.deepEqual(args.slice(0, 3), ['api', '--method', 'GET'])
    assert.doesNotMatch(args.join(' '), /logs|artifacts|credentials|token/)
  }
  assert.equal(data.total, 80)
  assert.equal(data.jobs[0].steps.length, 50)
  assert.equal(data.jobs[0].stepCount, 55)
  assert.equal(data.jobs[0].steps.at(-1)?.number, 55)
  assert.doesNotMatch(JSON.stringify(data), /private|fixturePrivateValue|credentials/)
})
test('run metadata rejects wrong repository, head, run and rerun on both reads, sanitizes errors', async () => {
  for (const change of [
    { html_url: url.replace('org', 'other') },
    { head_sha: 'b'.repeat(40) },
    { run_attempt: 4 },
    { id: 1 },
  ]) {
    await assert.rejects(read(page, { ...current, ...change }), { message: changedRun })
  }
  for (const change of [
    { html_url: url.replace('org', 'other') + '/job/11' },
    { head_sha: 'b'.repeat(40) },
    { run_attempt: 4 },
    { run_id: 1 },
  ]) {
    await assert.rejects(read({ total_count: 1, jobs: [{ ...job(11), ...change }] }), {
      message: changedRun,
    })
  }
  await assert.rejects(read({ total_count: 2, jobs: [job(1), job(1)] }), /Inconsistent/)
  await assert.rejects(read({ jobs: [] }), /incomplete/)
  await assert.rejects(
    readJobs(async () => {
      throw Error('gh secret')
    }, id),
    (e) => e instanceof Error && /gh auth/.test(e.message) && !e.message.includes('secret'),
  )
})
test('only verified, chosen failures and failed step metadata appear in editable Tester brief', async () => {
  const data = await read()
  const draft = investigationDraft(run, data, data, [13])
  assert.equal(draft.profile, 'Tester')
  for (const text of [
    id.repo,
    id.head,
    url + '/attempts/3',
    url + '/job/13',
    'job-13',
    'build-13',
    'timed_out',
  ])
    assert.ok(draft.instructions?.includes(text))
  assert.doesNotMatch(draft.instructions!, /job-11|job-12|setup|fixturePrivateValue|private/)
  for (const ids of [[], [12], [99], [13, 13], [1, 2, 3, 4, 5, 6, 7]])
    assert.throws(() => investigationDraft(run, data, data, ids))
  for (const change of [
    { repo: 'other/web' },
    { head: 'b'.repeat(40) },
    { attempt: 5 },
    { run: 9 },
    { jobs: [] },
  ]) {
    assert.throws(() => investigationDraft(run, data, { ...data, ...change }, [13]), /changed/)
  }
  const newer = structuredClone(data)
  newer.jobs[2].steps[1].name = 'edited'
  assert.throws(() => investigationDraft(run, data, newer, [13]), /changed/)
})
test('failure selection freezes while verifying and late results cannot revive stale selections', async () => {
  const data: WorkflowSnapshot = await read()
  const loading: JobState = { phase: 'loading' }
  const ready = jobTransition(loading, { type: 'received', request: loading, data })
  const action = { type: 'verify' as const, ids: [11], scope: 'one' }
  assert.equal(jobTransition(ready, action), ready)
  assert.equal(jobTransition(ready, { type: 'toggle', id: 12 }), ready)
  const chosen = jobTransition(ready, { type: 'toggle', id: 11 })
  for (const ids of [[], [13], [11, 11], [11, 13]])
    assert.equal(jobTransition(chosen, { ...action, ids }), chosen)
  assert.equal(jobTransition(chosen, { ...action, scope: '' }), chosen)
  const both = jobTransition(chosen, { type: 'toggle', id: 13 })
  const verify = jobTransition(both, action)
  const canceled = jobTransition(verify, { type: 'cancel' })
  assert.deepEqual(canceled, chosen)
  assert.equal(jobTransition(canceled, { type: 'verified', request: verify }), canceled)
  assert.equal(
    jobTransition(canceled, { type: 'error', request: verify, message: changedRun }),
    canceled,
  )
  assert.equal(jobTransition(verify, action), verify)
  assert.equal(verify.phase, 'verifying')
  for (const type of ['clear', 'reload'] as const)
    assert.equal(jobTransition(verify, { type }), verify)
  assert.equal(jobTransition(verify, { type: 'toggle', id: 13 }), verify)
  assert.equal(jobTransition(verify, { type: 'verified', request: loading }), verify)
  assert.deepEqual(jobTransition(verify, { type: 'verified', request: verify }), chosen)
  const denied = jobTransition(verify, { type: 'error', request: verify, message: 'access' })
  const stale = jobTransition(verify, { type: 'error', request: verify, message: changedRun })
  assert.equal(stale.phase, 'stale')
  assert.equal(jobTransition(stale, { type: 'reload' }), stale)
  assert.equal(jobTransition(stale, { type: 'verified', request: verify }), stale)
  assert.deepEqual(denied, { ...chosen, notice: 'access' })
  assert.deepEqual(jobTransition(denied, action), verify)
  const retry = jobTransition(denied, { type: 'reload' })
  assert.equal(jobTransition(retry, { type: 'received', request: loading, data }), retry)
  assert.equal(jobTransition(retry, { type: 'error', request: verify, message: 'late' }), retry)
  assert.deepEqual(jobTransition(retry, { type: 'received', request: retry, data }), ready)
})
