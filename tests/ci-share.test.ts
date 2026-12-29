import assert from 'node:assert/strict'
import test from 'node:test'
import { githubTarget, targetLabel, verifyRunResponse } from '../src/workspace/githubTarget.ts'
import { ciShareTransition as step, confirmFailures } from '../src/workspace/ciShare.ts'
import { jobOutcome } from '../src/workspace/githubFailures.ts'
import { type WorkflowRun } from '../shared/github.ts'

const repo = 'owner/web'
const run: WorkflowRun = {
  repo,
  run: 52433153059,
  head: 'c'.repeat(40),
  attempt: 2,
  name: 'Release',
  headBranch: 'ci',
  status: 'completed',
  conclusion: 'success',
}
const job = {
  id: 35,
  steps: [],
  status: 'completed',
  name: 'Lint',
  conclusion: 'success',
  stepCount: 0,
}
const jobList = { ...run, jobs: [job], total: 1 }
const query = { repo, workflow: { run: run.run, attempt: 2 } }
const data = { repo, runs: [run], issues: [], pulls: [], unavailable: [] }

test('an exact Actions link round-trips without accepting unsafe IDs, redirects or other resources', () => {
  const base = 'https://github.com/owner/web/actions/runs/'
  const url = base + run.run
  assert.equal(targetLabel(repo, undefined, query.workflow), url + '/attempts/2')
  assert.deepEqual(githubTarget(url + '/attempts/2/'), { phase: 'workflow', query })
  assert.deepEqual(githubTarget(url), {
    phase: 'workflow',
    query: { repo, workflow: { run: run.run } },
  })
  for (const bad of [
    '123?branch=1',
    '01',
    '1/attempts/01',
    '1/attempts/0',
    '1/attempts/9007199254740992',
    '1/job/77',
    '1#step:1',
    '0',
    '9007199254740992',
  ])
    assert.equal(githubTarget(base + bad).phase, 'invalid')
  for (const bad of [
    url.replace('github.com', 'x.github.com'),
    url.replace('web', '..'),
    url.replace('github.com', 'name@github.com'),
  ])
    assert.equal(githubTarget(bad).phase, 'invalid')
  verifyRunResponse(query, data)
  for (const bad of [
    { repo: 'other/repo' },
    { runs: [] },
    { runs: [run, run] },
    { runs: [{ ...run, attempt: 1 }] },
    { runs: [{ ...run, run: 123 }] },
    { runs: [{ ...run, repo: 'other/repo' }] },
  ])
    assert.throws(() => verifyRunResponse(query, { ...data, ...bad }))
})
test('only a fully loaded successful attempt can report all jobs passed', () => {
  assert.equal(jobOutcome(run, jobList).phase, 'passed')
  assert.equal(jobOutcome(run, { ...jobList, total: 2 }).phase, 'partial')
  assert.equal(jobOutcome(run, { ...jobList, total: 0, jobs: [] }).phase, 'empty')
  assert.equal(jobOutcome({ ...run, status: 'in_progress' }, jobList).phase, 'other')
  assert.equal(jobOutcome({ ...run, conclusion: 'cancelled' }, jobList).phase, 'other')
  assert.equal(
    jobOutcome(run, { ...jobList, jobs: [{ ...job, conclusion: 'skipped' }] }).phase,
    'other',
  )
  assert.equal(
    jobOutcome(run, { ...jobList, jobs: [{ ...job, conclusion: 'failure' }] }).phase,
    'failures',
  )
  assert.equal(
    jobOutcome(run, {
      ...jobList,
      jobs: [
        {
          ...job,
          stepCount: 1,
          steps: [{ name: 'Lint', number: 1, status: 'completed', conclusion: 'failure' }],
        },
      ],
    }).phase,
    'failures',
  )
})
test('verification freezes both fields and cannot resume after close or stale evidence', () => {
  let form = step({ phase: 'closed' }, { type: 'open' })
  form = step(form, { type: 'note', value: 'test' })
  form = step(form, { type: 'channel', value: 'review' })
  const checking = step(form, { type: 'confirm' })
  assert.equal(step(checking, { type: 'channel', value: 'general' }), checking)
  assert.equal(step(checking, { type: 'confirm' }), checking)
  const failure = { type: 'retry', request: checking, message: 'offline' } as const
  const retry = step(checking, failure)
  assert.deepEqual(retry, { phase: 'retry', channel: 'review', note: 'test', message: 'offline' })
  const next = step(retry, { type: 'confirm' })
  assert.equal(step(next, failure), next)
  const stale = step(next, { type: 'stale', request: next, message: 'changed' })
  assert.equal(step(stale, { type: 'confirm' }), stale)
  const closed = step(next, { type: 'close' })
  assert.equal(step(closed, failure), closed)
})
test('verify workflow title, branch, commit, attempt and repository before asking for jobs', async () => {
  for (const fields of [
    { name: 'new' },
    { headBranch: 'other' },
    { head: 'a'.repeat(40) },
    { attempt: 3 },
    { repo: 'org/b' },
  ]) {
    const reads: object[] = []
    await assert.rejects(
      confirmFailures(run, jobList, [35], async <T>(input: object) => {
        reads.push(input)
        return { ...data, runs: [{ ...run, ...fields }] } as T
      }),
    )
    assert.deepEqual(reads, [query])
  }
})
