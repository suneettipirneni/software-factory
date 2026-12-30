import { initialPicker, pickMessage } from '../src/goals/threadPicker.ts'
import type { Task } from '../src/tasks/types.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Goal } from '../shared/loops.ts'
import { projectChat } from '../src/team/projectChat.ts'
import { buildFeed, notices } from '../src/team/feed.ts'
import { threadSelection } from '../src/goals/teamBrief.ts'

const root = {
  repo: 'store',
  channel: 'returns',
  id: 'planning',
  created: 1,
  author: 'You',
  body: 'Check basket',
}
const selected = {
  ...root,
  id: 'observation',
  author: 'Tester',
  created: 2,
  parent: root.id,
  body: 'One dollar subtotal',
}
const posts = [root, selected, { ...selected, id: 'followup', created: 3, body: 'More scope' }]
const source = initialPicker(threadSelection(selected, posts)!).source
const goal: Goal = {
  id: 'goal1',
  repo: 'store',
  source,
  title: 'Fix totals',
  cycle: 1,
  budget: 2,
  next: 'Builder',
  instructions: 'Check',
  checks: ['Pass'],
  note: 'Needs operator review',
  steps: [],
  feedback: [],
  write: false,
  reviewBuilders: true,
  status: 'paused',
  started: 5,
  slot: 1,
  proposal: {
    id: 'first',
    created: 5,
    prompt: 'Check',
    cycle: 1,
    slot: 1,
    agent: 'Jamie',
    effort: 'medium',
    access: 'read-only',
  },
}
test('thread selection excludes unrelated projects, channels, assignments and later replies', () => {
  const options = threadSelection(selected, [
    ...posts,
    { ...root, repo: 'elsewhere' },
    { ...selected, id: 'shipping-note', channel: 'shipping' },
    { ...selected, id: 'derived', assignment: true },
  ])!
  assert.equal(options.options.length, 3)
  assert.deepEqual(
    source.messages.map((m) => m.id),
    [selected.id],
  )
  assert.deepEqual(
    pickMessage(options, initialPicker(options), {
      type: 'include',
      id: root.id,
    }).source.messages.map((m) => m.id),
    [root.id, selected.id],
  )
  assert.equal(threadSelection(selected, [selected]), undefined)
})
test('planning rejects a reused source and excludes ambiguous optional replies', () => {
  assert.equal(threadSelection({ ...selected, created: 5 }, posts), undefined)
  assert.equal(
    threadSelection(selected, [...posts, { ...selected, channel: 'shipping' }]),
    undefined,
  )
  assert.equal(threadSelection(selected, [...posts, { ...root, assignment: true }]), undefined)
  const thread = threadSelection(selected, [...posts, { ...posts[2], channel: 'shipping' }])
  assert.deepEqual(
    thread?.options.map((row) => row.id),
    [root.id, selected.id],
  )
})
test('one Team status reply links a delivery across approval and stop without a duplicate inbox entry', () => {
  const rows = buildFeed('store', posts, [], [goal])
  const receipt = rows.find((r) => r.delivery)!
  assert.equal(receipt.parent, root.id)
  assert.equal(receipt.channel, root.channel)
  assert.equal(receipt.delivery?.label, 'Builder approval needed')
  assert.equal(notices(rows).filter((r) => r.builder).length, 1)
  assert.equal(notices(rows).filter((r) => r.delivery).length, 0)
  const closed = buildFeed(
    'store',
    posts,
    [],
    [{ ...goal, status: 'stopped', proposal: undefined }],
  ).filter((r) => r.delivery)
  assert.equal(closed.length, 1)
  assert.equal(closed[0].id, receipt.id)
  assert.equal(closed[0].delivery?.label, 'Stopped')
})
test('a source receipt never attaches to replaced or ambiguous posts', () => {
  for (const changed of [
    [root],
    [...posts, selected],
    [root, { ...selected, channel: 'another' }],
    [root, { ...selected, body: 'New' }],
  ]) {
    assert.equal(
      buildFeed('store', changed, [], [goal]).some((p) => p.delivery),
      false,
    )
  }
  assert.equal(buildFeed('elsewhere', posts, [], [goal]).length, 0)
})

test('long thread messages attach only a selected exact passage, including repeated phrases', () => {
  const large = { ...root, body: 'total' + ' '.repeat(8200) + 'total' }
  const options = threadSelection(large, [large])!
  const source = pickMessage(options, initialPicker(options), {
    type: 'select',
    id: root.id,
    start: 8205,
    end: 8210,
  }).source
  assert.equal(source.messages[0].body, 'total')
  assert.equal(source.messages[0].excerptStart, 8205)
  assert.equal(
    buildFeed('store', [large], [], [{ ...goal, source }]).filter((p) => p.delivery).length,
    1,
  )
  assert.equal(
    buildFeed(
      'store',
      [{ ...large, body: large.body.slice(0, -1) }],
      [],
      [{ ...goal, source }],
    ).filter((p) => p.delivery).length,
    0,
  )
})

test('source handoffs show only the latest note from the exact agent assignment', () => {
  const running: Goal = {
    ...goal,
    status: 'running',
    proposal: undefined,
    steps: [
      {
        job: 'j1',
        id: 11,
        started: 1,
        cycle: 1,
        role: 'Lead',
        agent: 'Maya',
        commands: [],
        failed: 0,
        files: [],
        prompt: 'scope',
        outcome: 'completed',
        summary: 'Scoped',
      },
      {
        job: 'j2',
        id: 12,
        started: 2,
        cycle: 1,
        role: 'Builder',
        agent: 'Jay',
        commands: [],
        failed: 0,
        files: [],
        prompt: 'build',
      },
    ],
  }
  const message = {
    id: 'a',
    kind: 'progress' as const,
    body: 'Testing',
    source: 12,
    job: 'j2',
    author: 'Jay',
    created: 5,
    repo: 'store',
  }
  const task: Task = {
    job: 'j2',
    id: 12,
    goal: goal.id,
    repo: 'store',
    profile: 'Jay',
    agent: 'Codex',
    source: 'Codex',
    stage: 'Building',
    branch: 'main',
    seconds: 0,
    title: 'Fix totals',
    entries: [
      {
        kind: 'status',
        text: 'First',
        teamUpdate: { ...message, created: 4, id: 'b', body: 'First' },
      },
      { kind: 'status', text: 'Testing', teamUpdate: message },
      {
        kind: 'status',
        text: 'Other',
        teamUpdate: { ...message, id: 'c', created: 7, author: 'Other', body: 'Unrelated' },
      },
    ],
  }
  const leadTask: Task = { ...task, id: 11, job: 'j1', profile: 'Maya', entries: [] }
  function projected(saved = posts, rows = [leadTask, task]) {
    const feed = buildFeed('store', saved, rows, [running])
    return [
      ...projectChat(
        'store',
        feed,
        feed.find((p) => p.id === root.id),
      ).threadNotes,
    ].map((p) => p.body)
  }
  assert.deepEqual(projected(), ['First', 'Testing'])
  assert.deepEqual(projected([...posts, selected]), [])
  assert.deepEqual(projected([root, { ...selected, body: 'edited' }]), [])
  assert.deepEqual(projected(posts, [leadTask, { ...task, job: 'different' }]), [])
  assert.deepEqual(projected(posts, [leadTask, { ...task, goal: 'different' }]), [])
  function handoffs(task: Task) {
    return buildFeed('store', posts, [task], [running]).find((row) => row.delivery)!.delivery!
      .handoffs
  }
  for (const duplicate of [task, { ...task, id: 987 }, { ...task, job: 'duplicate' }]) {
    const row = buildFeed('store', posts, [duplicate, task], [running]).find((row) => row.delivery)!
    assert.equal(row.delivery!.handoffs[1].task, undefined)
    assert.equal(row.delivery!.handoffs[1].note, undefined)
  }
  const [lead, builder] = handoffs(task)
  assert.equal(lead.from, 'You')
  assert.equal(builder.from, 'Maya')
  assert.equal(builder.author, 'Jay')
  assert.equal(builder.note?.body, 'Testing')
  for (const patch of [
    { side: true },
    { goal: 'wrong' },
    { goalCycle: 9 },
    { goalRole: 'Tester' as const },
    { profile: 'Other' },
    { id: 232 },
    { job: 'wrong' },
    { repo: 'wrong' },
  ]) {
    const changed = handoffs({ ...task, ...patch })[1]
    assert.equal(changed.note, undefined)
    assert.equal(changed.task, undefined)
  }
})

test('revision feedback in Team links gaps and reruns without exposing command or evidence bodies', () => {
  const completed = {
    started: 1,
    cycle: 1,
    commands: [],
    files: [],
    prompt: '',
    outcome: 'completed',
    summary: 'Checked',
  }
  const revision: Goal = {
    ...goal,
    cycle: 2,
    checks: ['Discount', 'Limit'],
    steps: [
      {
        ...completed,
        role: 'Tester',
        job: 't',
        id: 1,
        failed: 1,
        suites: [{ command: 'pnpm test -- private', state: 'failed' }],
      },
      {
        ...completed,
        role: 'Reviewer',
        job: 'r',
        id: 2,
        failed: 0,
        criteria: [{ state: 'pass', evidence: 'internal details' }, { state: 'missing' }],
      },
    ],
  }
  const delivery = buildFeed('store', posts, [], [revision]).find((r) => r.delivery)!.delivery!
  assert.deepEqual(delivery.criteria, { cycle: 1, total: 2, gaps: [2] })
  assert.equal(delivery.reruns, 1)
  assert.doesNotMatch(JSON.stringify(delivery), /private|internal details/)
})

test('Team follows reruns by job across restarts and hides command, excerpt and review details', () => {
  const failed: Goal['steps'][number] = {
    role: 'Tester',
    agent: 'Taylor',
    cycle: 1,
    id: 11,
    job: 'one',
    outcome: 'completed',
    started: 1,
    files: [],
    commands: [],
    prompt: '',
    failed: 1,
    summary: 'Checked',
    suites: [{ command: 'pnpm test -- private', state: 'failed', excerpt: 'private assertion' }],
  }
  const note = 'Revising. Tester 1 · pnpm test -- private'
  const reviewer: Goal['steps'][number] = {
    ...failed,
    role: 'Reviewer',
    id: 12,
    job: 'review',
    suites: [],
    verification: { state: 'failed', reason: note },
  }
  const pass: Goal['steps'][number] = {
    ...failed,
    id: 13,
    job: 'two',
    cycle: 2,
    failed: 0,
    suites: [{ command: 'pnpm test -- private', state: 'passed' }],
    verification: { state: 'checked', reason: 'ok' },
  }
  function read(...attempts: Goal['steps']) {
    const copy = JSON.parse(
      JSON.stringify({ ...goal, cycle: 2, note, steps: [failed, reviewer, ...attempts] }),
    )
    const row = buildFeed('store', posts, [], [copy]).find((row) => row.delivery)!
    assert.doesNotMatch(JSON.stringify(row), /private/)
    return row.delivery!
  }
  for (const attempt of [
    { ...pass, job: 'one' },
    { ...pass, outcome: 'stopped' as const },
    { ...pass, failed: 1 },
    { ...pass, summary: '' },
  ]) {
    assert.equal(read(attempt).reruns, 1)
  }
  assert.equal(read(pass).reruns, 0)
  assert.deepEqual(read(pass).retries, [
    {
      phase: 'cleared',
      count: 1,
      failure: { agent: 'Taylor', cycle: 1, id: 11, job: 'one' },
      pass: { agent: 'Taylor', cycle: 2, id: 13, job: 'two' },
    },
  ])
  assert.equal(read(pass, { ...failed, job: 'three', id: 14, cycle: 3 }).reruns, 1)
  failed.role = 'Builder'
  failed.suites![0].cases = ['private test name']
  const pending = read(pass).retries[0]
  assert.equal(pending.phase, 'required')
  assert.equal(pending.missing, 1)
  assert.deepEqual(pending.incomplete, { agent: 'Taylor', cycle: 2, id: 13, job: 'two' })
  assert.equal(read({ ...pass, outcome: 'stopped' }).retries[0].missing, undefined)
})
