import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrictionItem } from '../src/workspace/useNotices.ts'
import {
  buildFeed,
  notices,
  noticeKey,
  markNotices,
  phase,
  steer,
  threadOf,
} from '../src/team/feed.ts'
import type { Task } from '../src/tasks/types.ts'
import type { Goal } from '../shared/loops.ts'
const task: Task = {
  id: 2,
  repo: 'a',
  title: 'Fix startup',
  branch: 'main',
  stage: 'Building',
  source: 'Codex',
  agent: 'Codex',
  seconds: 1,
  job: 'turn',
  following: true,
  entries: [],
}
test('assignment stays in its original thread as it runs, fails and returns to review', () => {
  const link = {
    id: 'link',
    repo: 'a',
    task: 2,
    channel: 'release',
    author: 'You',
    created: 1,
    body: 'Launch',
    parent: 'root',
    assignment: true,
  }
  const feed = (t: Task) =>
    buildFeed('a', [link], [t, { ...task, repo: 'b' }, { ...task, id: 3, side: true }], [])
  const rows = feed(task)
  assert.equal(rows.length, 1)
  assert.deepEqual(threadOf(rows[0]), { channel: 'release', parent: 'root' })
  const later = feed({ ...task, entries: [{ kind: 'assistant', text: 'Working' }] })[0]
  assert.equal(noticeKey(rows[0]), noticeKey(later))
  const failed = feed({ ...task, following: false, outcome: 'failed' })[0]
  assert.equal(failed.phase, 'Blocked')
  assert.notEqual(noticeKey(later), noticeKey(failed))
  assert.equal(
    phase({ ...task, following: false, stage: 'Review', outcome: 'completed' }),
    'Review',
  )
  assert.equal(phase({ ...task, following: false, stage: 'Done', decision: 'Approved' }), 'Closed')
  assert.equal(buildFeed('b', [link], [task], []).length, 0)
})
test('goal handoffs share a root and only the current owner needs attention', () => {
  const goal = {
    repo: 'a',
    id: 'g',
    status: 'paused',
    steps: [
      { id: 1, job: 'first' },
      { id: 2, job: 'turn' },
    ],
  } as Goal
  const rows = buildFeed(
    'a',
    [],
    [
      { ...task, id: 1, job: 'first', goal: 'g' },
      { ...task, goal: 'g' },
    ],
    [goal],
  )
  assert.equal(rows[0].phase, 'Handed off')
  assert.equal(rows[1].phase, 'Blocked')
  assert.equal(rows[1].parent, rows[0].id)
  assert.deepEqual(notices(rows), [rows[1]])
})
test('guidance ignores stale acknowledgements and repeated delivery while sending', () => {
  const send = { type: 'send', job: 'first', text: 'Verify on ARM' } as const
  const pending = steer({ state: 'idle' }, send)
  assert.equal(steer(pending, send), pending)
  assert.equal(steer(pending, { type: 'accept', job: 'other' }), pending)
  const failed = steer(pending, { type: 'reject', job: 'first' })
  assert.equal(failed.state, 'rejected')
  assert.deepEqual(steer(steer(failed, send), { type: 'accept', job: 'first' }), { state: 'idle' })
})

const finding: FrictionItem = {
  id: 'agent-11',
  repo: 'a',
  body: 'Slow preview',
  source: 2,
  done: false,
  notice: {
    reporter: 'Quinn',
    summary: 'Slow preview',
    evidence: '40 seconds',
    suggestion: 'Cache assets',
    repo: 'a',
    priority: 'Normal',
    source: 2,
    job: 'original',
    created: 40,
  },
}
const approved: Task = {
  ...task,
  following: false,
  stage: 'Done',
  decision: 'Approved',
  profile: 'Builder',
}
const fix: Task = {
  ...task,
  id: 3,
  parent: 2,
  stage: 'Queued',
  source: 'Local',
  following: false,
  job: undefined,
}
function report(edit: Partial<FrictionItem> = {}, tasks: Task[] = [approved]) {
  return buildFeed('a', [], tasks, [], [{ ...finding, ...edit }]).find((p) => p.issue)!
}
test('finding identity and assignment replies survive changes to the source and priority', () => {
  const open = report()
  assert.equal(open.phase, 'Open')
  assert.equal(open.author, 'Quinn')
  assert.equal(open.finding?.priority, 'Normal')
  const urgent = report({ priority: 'Urgent' })
  assert.equal(urgent.phase, 'Open')
  assert.equal(urgent.finding?.priority, 'Urgent')
  assert.equal(urgent.id, open.id)
  assert.notEqual(noticeKey(urgent), noticeKey(open))
  assert.equal(noticeKey(open), noticeKey(report({}, [task])))
  const assignment = {
    id: 'assignment',
    repo: 'a',
    channel: 'friction',
    parent: open.id,
    task: 3,
    assignment: true,
    created: 42,
    author: 'You',
    body: 'Fix it',
  }
  const rows = buildFeed('a', [assignment], [approved, fix], [], [{ ...finding, fix: 3 }])
  assert.equal(rows.find((p) => p.issue)?.task, 2)
  const reply = rows.find((p) => p.id === assignment.id)!
  assert.equal(reply.work?.id, 3)
  assert.deepEqual(threadOf(reply), threadOf(open))
  assert.equal(notices(rows).filter((p) => p.issue).length, 1)
})
test('only verified follow-ups queue a finding and finishing a job does not resolve it', () => {
  const linked = (...tasks: Task[]) => report({ fix: 3, owner: 'Sam' }, [approved, ...tasks])
  const queued = linked(fix)
  assert.equal(queued.phase, 'Queued')
  assert.equal(queued.finding?.fix?.id, 3)
  for (const invalid of [
    [],
    [{ ...fix, repo: 'other' }],
    [{ ...fix, parent: 16 }],
    [fix, { ...fix, repo: 'other' }],
  ]) {
    const unavailable = linked(...invalid)
    assert.equal(unavailable.phase, 'Open')
    assert.equal(unavailable.finding?.progress, 'unavailable')
    assert.equal(unavailable.finding?.fix, undefined)
  }
  const active = { ...task, id: 3, parent: 2, job: 'fix' }
  const running = linked(active)
  assert.notEqual(noticeKey(queued), noticeKey(running))
  assert.equal(running.finding?.progress, 'active')
  assert.equal(noticeKey(running), noticeKey(linked({ ...active, seconds: 22 })))
  assert.equal(
    linked({ ...active, following: false, outcome: 'failed' }).finding?.progress,
    'failed',
  )
  assert.equal(linked({ ...active, following: false, stage: 'Review' }).finding?.progress, 'review')
  const finished = linked({ ...active, following: false, stage: 'Done' })
  assert.equal(finished.phase, 'Open')
  assert.equal(finished.finding?.progress, 'finished')
  const resolved = report({ fix: 3, done: true, resolution: '  Measured 3s  ' }, [approved, fix])
  assert.equal(resolved.phase, 'Resolved')
  assert.equal(resolved.finding?.resolution, 'Measured 3s')
  assert.equal(resolved.task, 2)
})
test('acknowledging the latest version allows reopened and reverted notices to become unread again', () => {
  const open = report()
  const other = noticeKey({ ...open, repo: 'b' })
  let seen = markNotices([other], [open])
  for (const change of [
    { priority: 'Low' as const },
    {},
    { done: true },
    { done: true, resolution: 'Fixed' },
    {},
  ]) {
    const current = report(change)
    assert.ok(!seen.includes(noticeKey(current)))
    seen = markNotices(seen, [current])
    assert.deepEqual(seen, [other, noticeKey(current)])
  }
})

test('guidance opens only a unique receiving brief that includes its feedback index', () => {
  const goal = {
    repo: 'a',
    id: 'g',
    status: 'review',
    feedback: ['Check the discount'],
    guides: [{ job: 'first', index: 0, thread: 'goal', created: 2, receipt: 'one' }],
    steps: [
      { id: 1, job: 'first', role: 'Lead', slot: 0 },
      { id: 2, job: 'turn', role: 'Builder', slot: 1, guidanceRange: [0, 1] },
    ],
  } as Goal
  const receiver = { ...task, goal: 'g' }
  const display = (tasks: Task[]) =>
    buildFeed('a', [], tasks, [goal]).find((p) => p.guidance)?.guidance
  assert.equal(display([receiver])?.brief, receiver)
  for (const mismatch of [
    { repo: 'other' },
    { goal: 'h' },
    { id: 3 },
    { job: 'different' },
    { side: true },
  ]) {
    const conflict = { ...receiver, ...mismatch }
    assert.equal(display([conflict])?.brief, undefined)
    assert.equal(display([conflict, receiver])?.brief, undefined)
  }
  goal.steps[1].guidanceRange = [1, 2]
  assert.equal(display([receiver])?.status, 'Not included')
  assert.equal(display([receiver])?.brief, undefined)
})
