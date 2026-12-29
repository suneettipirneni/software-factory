import assert from 'node:assert/strict'
import test from 'node:test'
import { ciTopic, ciTopicId } from '../shared/ciTopic.ts'
import { teamPost } from '../shared/contracts.ts'
import { type WorkflowSnapshot, type WorkflowJob } from '../shared/github.ts'
import { ciSnapshot, ciDiscussion, ciPost, ciBody, ciNoteLimit } from '../src/team/ciDiscussion.ts'

const pin = { repo: 'Acme/Web', run: 12345678901, attempt: 2, head: 'c'.repeat(40) }
const failure = { status: 'completed', conclusion: 'failure' }
const run = { ...pin, ...failure, name: 'Checks', headBranch: 'fix/login' }
function job(id: number): WorkflowJob {
  return {
    id,
    name: 'Build ' + id,
    ...failure,
    stepCount: 10,
    steps: Array.from({ length: 8 }, (_, i) => ({
      ...failure,
      number: 8 - i,
      name: 'Task ' + (8 - i),
      conclusion: i === 7 ? 'success' : 'timed_out',
    })),
  }
}
const data: WorkflowSnapshot = { ...pin, total: 20, jobs: [job(3), job(1), job(2)] }
const topic = ciSnapshot(run, data, data, [3, 1])
const project = 'local/web'
const draft = { project, topic, channel: 'ci', note: 'Please investigate.' }

test('snapshot orders the selected failures, quotes the exact attempt and omits raw fields', () => {
  const newer = structuredClone(data)
  newer.repo = 'acme/web'
  newer.jobs.reverse()
  newer.jobs[0].name = 'Unrelated change'
  for (const j of newer.jobs) {
    Object.assign(j, { logs: 'sensitive', token: 'sensitive' })
    j.steps.reverse()
  }
  const copy = ciSnapshot(run, data, newer, [1, 3])
  assert.deepEqual(copy, topic)
  assert.deepEqual(
    copy.jobs.map((j) => j.id),
    [1, 3],
  )
  assert.deepEqual(
    copy.jobs[0].steps.map((s) => s.number),
    [2, 3, 4, 5, 6],
  )
  assert.equal(copy.jobs[0].omitted, 4)
  assert.equal(newer.jobs[0].steps[0].number, 1)
  assert.doesNotMatch(JSON.stringify(copy), /sensitive|token|logs/)
  const body = ciBody(copy, draft.note)
  assert.ok(body.includes('https://github.com/Acme/Web/actions/runs/12345678901/attempts/2'))
  assert.ok(body.includes(pin.head))
  assert.match(body, /untrusted/)
  assert.match(body, /> Job 1 "Build 1"/)
  assert.match(body, />   Step 6 "Task 6"/)
  assert.match(body, /4 additional failed or unloaded steps omitted/)
  assert.doesNotMatch(body, /Task 7|Task 1|Build 2|sensitive/)
})

test('rejects stale run, ambiguous selection, nonfailures and changes beyond the displayed steps', () => {
  for (const change of [
    { repo: 'other/web' },
    { attempt: 1 },
    { head: 'd'.repeat(40) },
    { run: 1 },
  ]) {
    assert.throws(() => ciSnapshot(run, { ...data, ...change }, data, [1]), /changed/)
    assert.throws(() => ciSnapshot(run, data, { ...data, ...change }, [1]), /changed/)
  }
  for (const ids of [[], [1, 1], [9], [1, 2, 3, 4, 5, 6, 7]])
    assert.throws(() => ciSnapshot(run, data, data, ids))
  for (const change of [
    { name: 'renamed' },
    { status: 'queued' },
    { stepCount: 11 },
    { conclusion: 'failure_again' },
  ]) {
    const current = structuredClone(data)
    Object.assign(current.jobs[0], change)
    assert.throws(() => ciSnapshot(run, data, current, [3]))
  }
  const changed = structuredClone(data)
  changed.jobs[0].steps[0].name = 'Different step 8'
  assert.throws(() => ciSnapshot(run, data, changed, [3]))
  const base = job(1)
  for (const jobs of [
    [base, base],
    [{ ...base, status: 'running' }],
    [{ ...base, stepCount: 2 }],
    [{ ...base, steps: [base.steps[0], base.steps[0]] }],
    [{ ...base, steps: [], conclusion: 'success' }],
    [{ ...base, steps: [{ ...base.steps[0], status: 'queued' }] }],
  ]) {
    const invalid = { ...data, jobs }
    assert.throws(() => ciSnapshot(run, invalid, invalid, [1]))
  }
  const jobs = [
    { ...base, steps: [], stepCount: 0 },
    { ...job(2), conclusion: 'success' },
  ]
  const snapshot = { ...data, jobs }
  assert.match(ciBody(ciSnapshot(run, snapshot, snapshot, [1, 2]), ''), /No failed step reported/)
})

test('root key binds project, run identity and job set while matching on the full saved metadata', () => {
  const post = ciPost([], draft)
  assert.deepEqual(teamPost.parse(post), post)
  assert.equal(post.body, ciBody(topic, draft.note))
  assert.deepEqual(ciDiscussion(project, { ...topic, repo: 'ACME/web' }, [post]), {
    phase: 'linked',
    root: post,
  })
  assert.throws(() => ciPost([post], { ...draft, channel: 'other' }))
  assert.equal(ciDiscussion('other', topic, [post]).phase, 'unlinked')
  assert.notEqual(ciTopicId('other', topic), post.id)
  for (const change of [
    { repo: 'other/web' },
    { run: 2 },
    { attempt: 3 },
    { head: 'a'.repeat(40) },
    { jobs: [topic.jobs[0]] },
  ]) {
    assert.notEqual(ciTopicId(project, { ...topic, ...change }), post.id)
  }
  for (const change of [
    { name: 'new' },
    { headBranch: 'other' },
    { jobs: topic.jobs.map((j) => ({ ...j, omitted: 6 })) },
  ]) {
    const newer = { ...topic, ...change }
    assert.equal(ciTopicId(project, newer), post.id)
    assert.equal(ciDiscussion(project, newer, [post]).phase, 'unavailable')
    assert.throws(() => ciPost([post], { ...draft, topic: newer }))
  }
  for (const rows of [
    [post, post],
    [post, { ...post, id: 'alias' }],
    ...[
      { ci: undefined },
      { repo: 'other' },
      { channel: 'invalid/channel' },
      { parent: 'root' },
      { author: 'other' },
      { body: 'wrong' },
      { assignment: true },
    ].map((change) => [{ ...post, ...change }]),
  ]) {
    assert.equal(ciDiscussion(project, topic, rows).phase, 'unavailable')
  }
})

test('strict Team sources reject malformed or unsafe metadata and mixed source types', () => {
  const post = ciPost([], draft)
  const github = {
    repo: pin.repo,
    number: 1,
    kind: 'issues',
    title: 'Issue',
    updatedAt: '2026-01-01T00:00:00Z',
  }
  const branch = {
    branch: 'HEAD',
    base: 'refs/heads/main',
    tip: pin.head,
    ancestor: pin.head,
    head: pin.head,
    paths: [],
  }
  for (const source of [{ github }, { branch }]) {
    assert.ok(teamPost.safeParse({ ...post, ci: undefined, ...source }).success)
    assert.equal(teamPost.safeParse({ ...post, ...source }).success, false)
  }
  for (const change of [
    { repo: '../wrong' },
    { run: 0 },
    { attempt: 2 ** 54 },
    { head: 'abc' },
    { name: 'bad\ntext' },
    { headBranch: 'bad\u202Etext' },
    { name: 'x'.repeat(1025) },
    { jobs: topic.jobs.toReversed() },
    { jobs: [] },
    { logs: 'hidden' },
  ])
    assert.equal(ciTopic.safeParse({ ...topic, ...change }).success, false)
  for (const change of [
    { project: ' ' },
    { channel: 'bad channel' },
    { note: 'x'.repeat(ciNoteLimit + 1) },
  ])
    assert.throws(() => ciPost([], { ...draft, ...change }))
})

test('full six-job selection fits the Team goal source limit with quoted names and maximal note', () => {
  const max = Number.MAX_SAFE_INTEGER
  const name = '"\\😀'.repeat(256)
  const huge = {
    ...run,
    repo: 'a'.repeat(39) + '/' + 'b'.repeat(100),
    name,
    headBranch: name,
    run: max,
    attempt: max,
  }
  const jobs = Array.from({ length: 6 }, (_, i) => ({
    id: max - i,
    name,
    status: 'completed',
    conclusion: 'failure',
    stepCount: max,
    steps: Array.from({ length: 6 }, (_, j) => ({
      ...failure,
      number: max - j,
      name,
      conclusion: 'startup_failure',
    })),
  }))
  const snap = { ...huge, total: 6, jobs }
  const selected = ciSnapshot(
    huge,
    snap,
    snap,
    jobs.map((j) => j.id),
  )
  const note = 'z'.repeat(ciNoteLimit)
  const post = ciPost([], { ...draft, note, topic: selected })
  assert.ok(post.body.length <= 8000)
  assert.ok(post.body.startsWith(note))
  assert.equal(post.body.match(/^> Job /gm)?.length, 6)
  assert.equal(post.body.match(/^>   Step /gm)?.length, 30)
  assert.match(post.body, /…"/)
  assert.doesNotMatch(post.body, /\p{Cs}/u)
  assert.equal(ciDiscussion(project, selected, [post]).phase, 'linked')
})
