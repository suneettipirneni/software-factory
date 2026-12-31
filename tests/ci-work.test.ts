import assert from 'node:assert/strict'
import test from 'node:test'
import type { RecordItem } from '../shared/contracts.ts'
import { runSource, type WorkflowRun } from '../shared/github.ts'
import type { Task } from '../src/tasks/types.ts'
import { ciSnapshot, ciPost } from '../src/team/ciDiscussion.ts'
import { proposePair, turnRequest } from '../src/team/discussion.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'
import { ciWork } from '../src/workspace/ciWork.ts'
import { investigationDraft } from '../src/workspace/githubFailures.ts'

const project = 'local/site'
const run: WorkflowRun = {
  repo: 'Org/Site',
  run: 12345678901,
  attempt: 3,
  head: 'c'.repeat(40),
  name: 'CI',
  headBranch: 'feature',
  status: 'completed',
  conclusion: 'failure',
}
const profile: RecordItem = { kind: 'Agents', name: 'Tester', body: 'Verify', id: 'tester' }
const snapshot = {
  ...run,
  total: 10,
  jobs: [11, 12].map((id) => ({
    id,
    name: 'Test "job" ' + id,
    status: 'completed',
    conclusion: 'failure',
    steps: [{ number: 1, name: 'Run tests', status: 'completed', conclusion: 'failure' }],
    stepCount: 1,
  })),
}
const draft = investigationDraft(run, snapshot, snapshot, [12, 11])
const instructions = draft.instructions!
const url = runSource(run)
function session(id: number, text = instructions): Task {
  return {
    id,
    job: 'job-' + id,
    repo: project,
    createdAt: id,
    source: 'Codex',
    agent: 'Codex',
    branch: project,
    stage: 'Review',
    title: 'Investigate',
    seconds: 1,
    instructions: text,
    entries: [{ kind: 'user', text }],
  }
}

test('composed launches, local queue and retries resolve current work before newer history', () => {
  const extra = 'First inspect the checkout.\n\n' + instructions + '\n\nExplain the impact.'
  const live = session(1, extra)
  const composition = composePrompt(live.title, extra, profile, { ...profile, name: 'Recipe' }, [
    { ...profile, name: 'Project note', body: 'Notes', savedAt: 123 },
  ])
  live.entries[0].text = composition.prompt
  live.referenceReceipts = composition.referenceReceipts
  const queued: Task = {
    ...live,
    id: 2,
    createdAt: 3,
    job: undefined,
    source: 'Local',
    stage: 'Queued',
    dispatchId: 'q1',
  }
  const retry: Task = {
    ...queued,
    id: 3,
    createdAt: undefined,
    startedAt: 2,
    dispatchId: 'q2',
    replaces: 1,
    entries: [{ kind: 'user', text: extra }],
  }
  const older = session(
    4,
    instructions.replaceAll('attempt 3', 'attempt 2').replace('/attempts/3', '/attempts/2'),
  )
  const moved = session(5, instructions.replace(run.head, 'b'.repeat(40)))
  const tasks = [older, retry, live, moved, queued]
  const rows = ciWork(project, { ...run, repo: 'org/site' }, tasks, [])
  assert.deepEqual(
    rows.map((r) => [r.task.id, r.current, r.attempt]),
    [
      [2, true, 3],
      [3, true, 3],
      [1, true, 3],
      [5, false, 3],
      [4, false, 2],
    ],
  )
  assert.equal(rows[3].head, 'b'.repeat(40))
  assert.ok(rows.every((r) => r.kind === 'investigation'))
  assert.deepEqual(rows[0].jobs, [12, 11])
  assert.deepEqual(
    tasks.map((t) => t.id),
    [4, 3, 1, 5, 2],
  )
})

test('real Team turns require a unique, unchanged CI root, channel and exact handoff topic', () => {
  const topic = ciSnapshot(run, snapshot, snapshot, [12, 11])
  const root = ciPost([], { project, channel: 'build', topic, note: 'Please assess.' })
  const { plan } = proposePair(
    [profile, { ...profile, id: 'peer', name: 'Peer' }],
    profile.name,
    'Peer',
    '2',
  )
  assert.ok(plan)
  const automatic = turnRequest(
    { ...plan, limit: null, root, turns: 0, attempt: crypto.randomUUID() },
    [root],
  )
  const adaptive = {
    ...session(1, automatic.prompt),
    handoff: automatic.handoff,
    access: automatic.access,
  }
  assert.equal(ciWork(project, run, [adaptive], [root])[0]?.kind, 'discussion')
  for (const patch of [{ turn: 2 }, { limit: 2 }]) {
    assert.deepEqual(
      ciWork(project, run, [{ ...adaptive, handoff: { ...adaptive.handoff!, ...patch } }], [root]),
      [],
    )
  }
  const request = turnRequest({ ...plan, root, turns: 0 }, [root])
  const task = { ...session(1, request.prompt), handoff: request.handoff, access: request.access }
  assert.deepEqual(ciWork(project, run, [task], [root]), [
    { task, kind: 'discussion', jobs: [11, 12], attempt: 3, head: run.head, current: true },
  ])
  assert.equal(ciWork(project, { ...run, attempt: 4 }, [task], [root])[0].current, false)
  for (const posts of [
    [],
    [root, root],
    [{ ...root, repo: 'other' }],
    [{ ...root, author: 'Peer' }],
    [{ ...root, body: root.body + '!' }],
    [{ ...root, ci: { ...topic, name: 'Modified' } }],
  ])
    assert.deepEqual(ciWork(project, run, [task], posts), [])
  // Invalid discussion metadata must never fall back to direct investigation matching.
  for (const change of [
    { discussion: undefined },
    { discussion: 'unknown' },
    { channel: 'other' },
    { topic: 'different' },
  ]) {
    assert.deepEqual(
      ciWork(
        project,
        run,
        [{ ...session(1), handoff: { ...request.handoff!, ...change } }],
        [root],
      ),
      [],
    )
  }
})

test('a handoff must match the admitted operator prompt and turn, even on a resumed discussion', () => {
  const root = ciPost([], {
    project,
    channel: 'build',
    topic: ciSnapshot(run, snapshot, snapshot, [11]),
    note: 'Look into this.',
  })
  const { plan } = proposePair(
    [profile, { ...profile, id: 'peer', name: 'Peer' }],
    profile.name,
    'Peer',
    '2',
  )
  assert.ok(plan)
  const posts = [
    root,
    {
      id: 'reply',
      parent: root.id,
      repo: project,
      channel: root.channel,
      created: 2,
      author: 'Tester',
      body: 'First check complete.',
    },
  ]
  const request = turnRequest({ ...plan, root, turns: 1, previous: 1 }, posts)
  const { handoff, prompt } = request
  assert.ok(handoff)
  const task: Task = {
    ...session(2, prompt),
    handoff,
    profile: request.profile,
    access: request.access,
    following: true,
  }
  const linked = (item: Task) => ciWork(project, run, [item], posts).length
  assert.equal(linked(task), 1)
  assert.equal(
    linked({
      ...task,
      instructions: '  ' + prompt + '\n',
      entries: [
        ...task.entries,
        { kind: 'assistant', text: 'Verified' },
        { kind: 'user', text: 'Follow up' },
      ],
    }),
    1,
  )
  assert.equal(linked({ ...task, job: undefined }), 0)
  assert.equal(linked({ ...task, instructions: undefined }), 0)
  assert.equal(linked({ ...task, entries: [{ kind: 'assistant', text: prompt }] }), 0)
  assert.equal(
    linked({ ...task, entries: [{ kind: 'user', text: 'Other work' }, ...task.entries] }),
    0,
  )
  for (const change of [{ turn: 1 }, { limit: 3 }, { from: 'You' }])
    assert.equal(linked({ ...task, handoff: { ...handoff, ...change } }), 0)
  for (const text of [
    'Unrelated task',
    instructions,
    root.body,
    prompt.replace('Turn 2 of 2.', 'Turn 1 of 2.'),
    prompt.replace('in #build.', 'in #other.'),
    prompt.replace(root.body, root.body + ' altered'),
    prompt.replace('Topic from the operator: ', 'Quoted: '),
    prompt.replace(root.body, 'Another topic') + '\n\nTopic from the operator: ' + root.body,
  ]) {
    assert.equal(
      linked({ ...task, instructions: text, entries: [{ kind: 'user', text }] }),
      0,
      text,
    )
  }
})

test('excludes ambiguous session identities, imports, simulations and unrelated scopes', () => {
  const live = session(1)
  for (const change of [
    { job: undefined },
    { source: 'Demo' },
    { source: 'Transcript' },
    { source: 'Local' },
    { agent: 'Claude' },
    { repo: 'local/other' },
    { stage: 'Queued' },
  ] as const)
    assert.deepEqual(ciWork(project, run, [{ ...live, ...change }], []), [])
  for (const tasks of [
    [live, { ...session(2), id: 1 }],
    [live, { ...session(2), job: live.job }],
    [1, 2].map((id) => ({
      ...session(id),
      job: undefined,
      source: 'Local' as const,
      stage: 'Queued' as const,
      dispatchId: 'duplicate',
    })),
  ])
    assert.deepEqual(ciWork(project, run, tasks, []), [])
  for (const other of [
    { ...run, run: 123 },
    { ...run, repo: 'Other/Site' },
  ])
    assert.deepEqual(ciWork(project, other, [live], []), [])
})

test('only initial operator instructions can establish investigation provenance', () => {
  const live = session(1)
  const later = { kind: 'user' as const, text: instructions }
  for (const task of [
    { ...live, instructions: undefined },
    { ...live, instructions: 'Please check CI.' },
    { ...live, entries: [{ kind: 'assistant' as const, text: instructions }] },
    { ...live, entries: [{ kind: 'user' as const, text: 'Unrelated' }, later] },
    {
      ...live,
      entries: [
        {
          kind: 'user' as const,
          text: composePrompt(live.title, 'Other', profile, undefined, [
            { ...profile, body: instructions },
          ]).prompt,
        },
      ],
    },
    {
      ...live,
      entries: [
        {
          kind: 'user' as const,
          text: composePrompt(live.title, 'Other', profile, { ...profile, body: instructions })
            .prompt,
        },
      ],
    },
    {
      ...live,
      entries: [{ kind: 'user' as const, text: 'Quoted material\n\n' + instructions + '\n\nEnd' }],
    },
  ])
    assert.deepEqual(ciWork(project, run, [task], []), [])
})

test('rejects quoted, duplicated, mismatched and malformed run or job locators', () => {
  const job = 'Job 9 "other" · "failure"\n' + url + '/job/9'
  for (const text of [
    instructions
      .split('\n')
      .map((s) => '> ' + s)
      .join('\n'),
    '```text\n' + instructions + '\n```',
    JSON.stringify(instructions),
    instructions + '\n\n' + instructions,
    instructions + '\n\n' + job.replace('Job 9 ', 'Job 12 ').replace('/job/9', '/job/12'),
    instructions + '\n\n' + url + '/job/19',
    instructions.replace('/job/12', '/job/120'),
    instructions.replace('/job/11', '/job/11?other'),
    instructions.replace('Job 11 ', '> Job 11 '),
    instructions.replace(url + '/job/11', ''),
    instructions.replace('/attempts/3', '/attempts/30'),
    instructions.replace(url, 'https://github.com/other/site/actions/runs/' + run.run),
    instructions.replace(run.head, 'deadbeef'),
    instructions.replace('Job 12 ', 'Job 012 '),
    instructions.replace('Job 12 ', 'Job 99999999999999999999 '),
    instructions.replace(' · head ', ' · commit '),
    instructions.split('Job 12')[0],
    'Workflow "Job 11" · branch "' + url + '/job/11"',
  ])
    assert.deepEqual(ciWork(project, run, [session(1, text)], []), [], text)
})
