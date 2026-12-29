import assert from 'node:assert/strict'
import test from 'node:test'
import { ciSnapshot } from '../shared/ciSnapshot.ts'
import { changedRun } from '../shared/github.ts'
import { compareCi } from '../src/workspace/compareCi.ts'

const identity = { repo: 'Acme/Web', run: 101, attempt: 2, head: 'a'.repeat(40) }
const failure = { status: 'completed', conclusion: 'failure' }
const run = { ...identity, ...failure, name: 'CI', headBranch: 'main' }
const data = { repo: identity.repo, issues: [], pulls: [], unavailable: [], runs: [run] }
const step = { ...failure, number: 2, name: 'Test' }
const job = { ...failure, id: 45, name: 'Build', steps: [step], stepCount: 1 }
const other = { ...job, id: 46 }
const snapshot = { ...identity, total: 2, jobs: [job, other] }
const order = [46, 45]
const pin = { topic: ciSnapshot(run, snapshot, snapshot, order), partial: false, order }
const latest = { repo: identity.repo, workflow: { run: identity.run } }

function reader(...responses: unknown[]) {
  const calls: object[] = []
  async function read<T>(query: object) {
    calls.push(query)
    if (!responses.length) throw Error('Unexpected read')
    const value = responses.shift()
    if (value instanceof Error) throw value
    return value as T
  }
  return { calls, read }
}

test('reads latest then the pinned attempt and compares canonical failures only', async () => {
  const repo = 'ACME/web'
  const setup = { ...step, number: 1, conclusion: 'success' }
  const { calls, read } = reader(
    { ...data, repo, runs: [{ ...run, repo }] },
    {
      ...snapshot,
      repo,
      total: 3,
      jobs: [other, { ...job, steps: [step, setup], stepCount: 2 }, { ...job, id: 47 }],
    },
  )
  assert.deepEqual(await compareCi(pin, read), {
    phase: 'same',
    run: { ...run, repo },
    reasons: [],
  })
  assert.deepEqual(calls, [latest, identity])
})

test('new attempt or commit stops before reading jobs', async () => {
  for (const current of [
    { ...run, attempt: 3, status: 'queued', conclusion: '' },
    { ...run, head: 'b'.repeat(40) },
  ]) {
    const { calls, read } = reader({ ...data, runs: [current] })
    const result = await compareCi(pin, read)
    assert.equal(result.phase, current.attempt === 3 ? 'rerun' : 'changed')
    assert.deepEqual(result.run, current)
    assert.equal(result.reasons.length, 1)
    assert.deepEqual(calls, [latest])
  }
})

test('rejects ambiguous latest runs, foreign repositories, malformed metadata and regressions', async () => {
  for (const invalid of [
    null,
    { ...data, repo: 'other/web' },
    { ...data, runs: [run, run] },
    { ...data, unavailable: ['runs'] },
    ...[
      { run: 102 },
      { repo: 'other/web' },
      { head: 'bad' },
      { attempt: 1 },
      { attempt: 0 },
      { name: null },
      { conclusion: '' },
      { headBranch: undefined },
    ].map((change) => ({ ...data, runs: [{ ...run, ...change }] })),
  ]) {
    const { calls, read } = reader(invalid)
    await assert.rejects(compareCi(pin, read), /workflow|older attempt/i)
    assert.deepEqual(calls, [latest])
  }
})

test('rejects late changes and malformed pages even if selected jobs are missing', async () => {
  for (const change of [
    { repo: 'other/web' },
    { attempt: 3 },
    { run: 102 },
    { head: 'b'.repeat(40) },
    { total: 1 },
    { jobs: [job, job] },
    { jobs: [{ ...job, status: 'queued' }] },
    { jobs: [{ ...job, steps: [step, step], stepCount: 2 }] },
    { jobs: [{ ...job, id: 99, stepCount: 0 }] },
    { jobs: [{ ...job, steps: [{ ...step, status: 'in_progress' }] }] },
  ]) {
    await assert.rejects(compareCi(pin, reader(data, { ...snapshot, ...change }).read))
  }
  await assert.rejects(compareCi(pin, reader(data, Error(changedRun)).read), {
    message: changedRun,
  })
})

test('distinguishes missing, partial and no longer failing jobs', async () => {
  for (const total of [1, 2]) {
    const page = {
      ...snapshot,
      total,
      jobs: [{ ...job, conclusion: 'success', steps: [], stepCount: 0 }],
    }
    const result = await compareCi(pin, reader(data, page).read)
    assert.equal(result.phase, 'changed')
    assert.match(
      result.reasons.join(' '),
      total === 1 ? /46 is missing/ : /46 is absent from the partial list/,
    )
    assert.match(result.reasons.at(-1)!, /45 is no longer/)
  }
  const partial = await compareCi(pin, reader(data, { ...snapshot, total: 3 }).read)
  assert.deepEqual(partial.reasons, ['The job list is now partial.'])
})

test('explains changed failure numbers and labels without revealing remote text', async () => {
  const changed = { ...job, name: 'private name', steps: [{ ...step, number: 7 }] }
  const result = await compareCi(pin, reader(data, { ...snapshot, jobs: [changed, other] }).read)
  assert.equal(result.phase, 'changed')
  assert.match(result.reasons.join(' '), /45 was renamed.*45 step 2.*45 step 7/)
  assert.doesNotMatch(result.reasons.join(' '), /private/)
})

test('caps changes and reports pinned jobs in selection order', async () => {
  const updated = { ...run, name: 'private workflow', headBranch: 'private branch' }
  const jobs = snapshot.jobs.map((j) => ({
    ...j,
    name: 'private job',
    conclusion: 'error',
    stepCount: 2,
    steps: [{ ...step, name: 'private step', conclusion: 'error' }],
  }))
  const result = await compareCi(
    pin,
    reader({ ...data, runs: [updated] }, { ...snapshot, jobs }).read,
  )
  assert.equal(result.reasons.length, 6)
  assert.match(
    result.reasons.join(' '),
    /workflow name.*branch.*46 was renamed.*conclusion.*omitted.*46 step 2 was renamed/,
  )
  assert.doesNotMatch(result.reasons.join(' '), /private/)
})
