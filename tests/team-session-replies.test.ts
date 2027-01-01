import { sessionPrompt } from '../shared/sessionResult.ts'
import { waitingRequests } from '../src/team/waiting.ts'
import { projectChat, shiftMessages } from '../src/team/projectChat.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Entry, Task } from '../src/tasks/types.ts'
import type { TeamUpdate } from '../shared/teamUpdate.ts'
import type { Goal } from '../shared/loops.ts'
import { buildFeed, noticeKey, notices, threadOf, type Update } from '../src/team/feed.ts'
import { attentionQueue } from '../src/team/attention.ts'
import { pendingBlocker, answerTransition, threadQuestions } from '../src/team/blockerAnswer.ts'
import { steerTarget } from '../src/team/sessionReplies.ts'
import { steeringDelivery } from '../src/transcript/steeringDelivery.ts'
import { updateDrafts } from '../src/team/drafts.ts'

const repo = 'app'
const task: Task = {
  id: 2,
  repo,
  source: 'Codex',
  profile: 'Lee',
  agent: 'Codex',
  stage: 'Building',
  job: 'second',
  steerableJob: 'second',
  following: true,
  title: 'Check checkout',
  branch: 'main',
  createdAt: 1,
  startedAt: 2,
  entries: [],
  seconds: 0,
}
const topic: Update = {
  repo,
  channel: 'release',
  author: 'You',
  id: 'topic',
  body: 'Check deployment',
  created: 1,
}
const assignment = { ...topic, id: 'assign', parent: topic.id, task: 2, assignment: true }
function note(patch: Partial<TeamUpdate> = {}): Entry {
  const teamUpdate: TeamUpdate = {
    id: 'a',
    source: task.id,
    job: 'second',
    repo,
    created: 3,
    body: 'Need logs',
    author: 'Lee',
    kind: 'blocker',
    ...patch,
  }
  return { kind: 'status', teamUpdate, text: teamUpdate.body }
}
const active = { ...task, entries: [note(), note()] }
const replies = (rows: Update[]) => rows.filter((p) => p.reply)
test('live notes attach to engineering and original assignment roots with stable replay and notice IDs', () => {
  const plain = buildFeed(repo, [], [active], [])
  assert.equal(plain.length, 2)
  const reply = plain[1]
  assert.deepEqual(threadOf(reply), { channel: 'engineering', parent: 'session-2' })
  assert.equal(reply.author, 'Lee')
  assert.equal(reply.task, 2)
  assert.equal(reply.work, undefined)
  assert.equal(reply.body, 'Need logs')
  const assigned = buildFeed(repo, [topic, assignment], [active], [])
  assert.deepEqual(threadOf(assigned[2]), { channel: 'release', parent: 'topic' })
  assert.equal(assigned[2].id, reply.id)
  const replay = buildFeed(repo, [], [JSON.parse(JSON.stringify(active))], [])
  assert.equal(noticeKey(replay[1]), noticeKey(reply))
  assert.deepEqual(notices(plain), [reply, plain[0]])
})
test('history before base survives only on its own session and cannot reactivate old blockers', () => {
  const follow = {
    ...task,
    base: 2,
    entries: [
      note({ job: 'first' }),
      { kind: 'user' as const, text: 'continue' },
      note({ job: 'first', id: 'stale' }),
      note({ id: 'cross', repo: 'other' }),
      note({ id: 'wrong', source: 3 }),
      note({ id: 'spoof', author: 'Different' }),
    ],
  }
  const rows = buildFeed(repo, [], [follow], [])
  assert.equal(replies(rows).length, 1)
  assert.equal(rows[1].reply?.type === 'note' && rows[1].reply.state, 'history')
  assert.deepEqual(attentionQueue(repo, rows, [follow], []), [])
  for (const t of [
    { ...active, side: true },
    { ...active, repo: 'other' },
    { ...active, source: 'Transcript' as const },
  ])
    assert.equal(replies(buildFeed(repo, [], [t], [])).length, 0)
})
test('discussion handoffs use the exact topic in their project and channel without creating a session root', () => {
  const turn = {
    ...active,
    handoff: {
      channel: 'release',
      discussion: 'topic',
      topic: 'Check',
      turn: 1,
      limit: 2,
      from: 'You',
    },
  }
  const rows = buildFeed(repo, [topic], [turn], [])
  assert.equal(rows.length, 2)
  assert.equal(rows[1].parent, topic.id)
  assert.equal(rows[1].channel, 'release')
  for (const posts of [[], [{ ...topic, channel: 'other' }], [{ ...topic, repo: 'other' }]])
    assert.deepEqual(replies(buildFeed(repo, posts, [turn], [])), [])
})
test('goal steps share the first job, restore saved notes once and retire stale pipeline blockers', () => {
  const goal = {
    id: 'goal',
    repo,
    status: 'running',
    steps: [
      { id: 1, job: 'first' },
      { id: 2, job: 'second', agent: 'Lee', teamUpdates: [note().teamUpdate] },
    ],
  } as Goal
  const first = {
    ...task,
    id: 1,
    job: 'first',
    goal: 'goal',
    entries: [note({ id: 'early', job: 'first', source: 1 })],
  }
  for (const entries of [[], active.entries]) {
    const tasks = [first, { ...active, goal: 'goal', entries }]
    const rows = buildFeed(repo, [], tasks, [goal])
    assert.equal(replies(rows).length, 2)
    assert.ok(replies(rows).every((p) => p.parent === 'first' && p.channel === 'goals'))
    const actions = attentionQueue(repo, rows, tasks, [goal])
    assert.equal(actions.length, 1)
    assert.equal(actions[0].post.task, 2)
  }
})
test('a newer update, completion, snooze or retry retires a live blocker', () => {
  const rows = buildFeed(repo, [], [active], [])
  assert.equal(attentionQueue(repo, rows, [active], [])[0].kind, 'Blocker')
  for (const t of [
    { ...active, following: false },
    { ...active, snooze: 100 },
    { ...active, job: 'later' },
  ])
    assert.deepEqual(attentionQueue(repo, rows, [t], [], 10), [])
  const changed = { ...active, entries: [note(), note({ id: 'next', kind: 'progress' })] }
  assert.deepEqual(attentionQueue(repo, buildFeed(repo, [], [changed], []), [changed], []), [])
})
test('steering requires exactly one matching live session in the thread, including assignment replies', () => {
  const rows = buildFeed(repo, [topic, assignment], [active], [])
  assert.equal(steerTarget(topic, rows), active)
  const plain = buildFeed(repo, [], [active], [])
  assert.equal(steerTarget(plain[0], plain), active)
  const other = { ...active, id: 3, job: 'parallel', steerableJob: 'parallel' }
  assert.equal(steerTarget(topic, [...rows, { ...rows[1], work: other }]), undefined)
  assert.equal(steerTarget(topic, [...rows, { ...rows[1], work: other, channel: 'else' }]), active)
  for (const patch of [
    { following: false },
    { paused: true },
    { job: 'retry' },
    { goal: 'x' },
    { repo: 'else' },
    { side: true },
    { outcome: 'completed' as const },
  ])
    assert.equal(steerTarget(topic, [{ ...rows[1], work: { ...active, ...patch } }]), undefined)
})
test('journal and HTTP acknowledgement produce one guidance reply, keeping subsequent edits', () => {
  const delivery = steeringDelivery()
  const target = { repo, channel: 'release', parent: 'topic' }
  const old = updateDrafts([], { type: 'edit', target, body: 'Check' }, 1)
  assert.ok(old.phase === 'changed')
  const edited = updateDrafts(old.rows, { type: 'edit', target, body: 'New draft' }, 2)
  assert.ok(edited.phase === 'changed')
  let receipts = 0
  const attempt = delivery.begin('second', 'team', 'Check', () => {
    receipts++
    assert.equal(
      updateDrafts(edited.rows, { type: 'posted', draft: old.rows[0] }, 3).phase,
      'rejected',
    )
  })
  assert.ok(attempt)
  assert.equal(
    delivery.begin('second', 'team', 'Check', () => {}),
    undefined,
  )
  const receipt: Entry = {
    kind: 'user',
    time: new Date(5).toISOString(),
    text: 'Check',
    steeringId: attempt.requestId,
  }
  const current = { ...task, entries: [receipt, receipt] }
  delivery.transition('second', { type: 'observe', task: current })
  delivery.transition('second', { type: 'accept', attempt })
  assert.equal(receipts, 1)
  const rows = buildFeed(repo, [topic, assignment], [current], [])
  assert.equal(replies(rows).length, 1)
  assert.equal(rows[2].author, 'You')
  assert.equal(rows[2].body, 'Check')
  assert.equal(rows[2].parent, topic.id)
  assert.equal(notices(rows).length, 1)
})

test('clock updates reuse the journal index while routing still checks project and job', () => {
  let reads = 0
  const filler: Entry = {
    kind: 'tool',
    text: 'ls',
    get teamUpdate() {
      reads++
      return undefined
    },
  }
  const entries: Entry[] = [
    ...Array(20000).fill(filler),
    note(),
    { kind: 'assistant', text: 'Latest' },
  ]
  const archived = { ...task, entries, following: false }
  assert.equal(replies(buildFeed(repo, [], [archived], [])).length, 1)
  const first = reads
  assert.equal(first, 20000)
  for (let seconds = 1; seconds <= 20; seconds++)
    assert.equal(replies(buildFeed(repo, [], [{ ...archived, seconds }], [])).length, 1)
  assert.equal(reads, first)
  assert.equal(replies(buildFeed('another', [], [{ ...archived, repo: 'another' }], [])).length, 0)
  assert.equal(replies(buildFeed(repo, [], [{ ...archived, job: 'different' }], [])).length, 0)
  assert.equal(
    replies(buildFeed(repo, [], [{ ...archived, entries: [...entries, note({ id: 'b' })] }], []))
      .length,
    2,
  )
})

test('only a confirmed answer to the actual blocker retires its inbox action', () => {
  const answer: Entry = {
    kind: 'user',
    steeringId: 'request',
    blockerId: 'a',
    text: 'Use the test logs.',
  }
  for (const [entry, waiting] of [
    [answer, false],
    [{ ...answer, blockerId: undefined }, true],
    [{ ...answer, blockerId: 'other' }, true],
  ] as const) {
    const t = { ...task, entries: [note(), entry] }
    const rows = buildFeed(repo, [], [t], [])
    assert.equal(attentionQueue(repo, rows, [t], []).length, Number(waiting))
    const question = rows.find((r) => r.reply?.type === 'note')!.reply
    assert.ok(question?.type === 'note')
    assert.equal(question.answeredBy, waiting ? undefined : 'steering-request')
  }
  const t = { ...task, entries: [note(), note({ id: 'b' }), answer] }
  const rows = buildFeed(repo, [], [t], [])
  assert.equal(attentionQueue(repo, rows, [t], [])[0].post.id, 'team-update-b')
})

test('uncertain answer cannot be retried as an unrelated steer or acknowledged by a mismatched event', () => {
  const delivery = steeringDelivery()
  let cleared = false
  const first = delivery.begin(
    'second',
    'team',
    'Yes',
    () => {
      cleared = true
    },
    'a',
  )!
  delivery.transition('second', { type: 'uncertain', attempt: first })
  for (const id of ['b', undefined])
    assert.equal(
      delivery.begin('second', 'team', 'Yes', () => {}, id),
      undefined,
    )
  const entry: Entry = { kind: 'user', steeringId: first.requestId, text: 'Yes' }
  assert.equal(
    delivery.transition('second', { type: 'observe', task: { ...task, entries: [entry] } }),
    'waiting',
  )
  assert.equal(cleared, false)
  assert.equal(
    delivery.transition('second', {
      type: 'observe',
      task: { ...task, entries: [{ ...entry, blockerId: 'a' }] },
    }),
    'accepted',
  )
  assert.equal(cleared, true)
})

test('a Team answer stays pinned to one question and one selected session', () => {
  const rows = buildFeed(repo, [], [active], [])
  const question = pendingBlocker(active, rows)!
  assert.equal(question.id, 'a')
  for (const other of [
    { ...active, id: 1000 },
    { ...active, repo: 'foreign' },
    { ...active, job: 'new' },
  ]) {
    assert.equal(pendingBlocker(other, rows), undefined)
  }
  assert.equal(pendingBlocker(active, [...rows, ...rows]), undefined)
  const selected = answerTransition({ phase: 'idle' }, { type: 'choose', id: question.id })
  assert.equal(answerTransition(selected, { type: 'observe', id: 'a' }), selected)
  const changed = answerTransition(selected, { type: 'observe', id: 'b' })
  assert.equal(changed.phase, 'changed')
  assert.equal(answerTransition(changed, { type: 'observe', id: 'a' }), changed)
  assert.deepEqual(answerTransition(changed, { type: 'choose', id: 'b' }), {
    phase: 'answering',
    id: 'b',
  })
  assert.equal(answerTransition(changed, { type: 'cancel' }).phase, 'idle')
  assert.equal(answerTransition(selected, { type: 'observe', answered: true }).phase, 'idle')
})

test('inline answer actions belong only to unique current questions under the visible root', () => {
  const rows = buildFeed(repo, [topic, assignment], [active], [])
  const question = replies(rows)[0]
  const targets = (...posts: Update[]) => threadQuestions(topic, [active], posts)
  assert.equal(targets(question).get(question), active)
  for (const other of [
    { ...question, parent: 'other' },
    { ...question, channel: 'other' },
    { ...question, repo: 'other' },
    { ...question, task: 4 },
  ])
    assert.equal(targets(other).size, 0)
  assert.equal(targets(question, question).size, 0)
  assert.equal(threadQuestions(question, [active], rows).size, 0)
  assert.equal(threadQuestions(undefined, [active], rows).size, 0)
  if (question.reply?.type !== 'note') throw Error('missing question')
  assert.equal(targets({ ...question, reply: { ...question.reply, answeredBy: 'done' } }).size, 0)
  assert.equal(targets({ ...question, reply: { ...question.reply, state: 'superseded' } }).size, 0)
})

test('project strip prioritizes live questions and follows the journal after resolution', () => {
  const other = { ...task, id: 1, job: 'first', createdAt: 0 }
  function strip(current: Task) {
    const tasks = [other, current]
    const posts = buildFeed(repo, [topic, assignment], tasks, [])
    return shiftMessages(
      projectChat(repo, posts).live,
      posts,
      attentionQueue(repo, posts, tasks, [], 5),
    )
  }
  const shift = strip(active)
  assert.deepEqual(
    shift.rows.map((r) => r.task),
    [2, 1],
  )
  assert.equal(shift.messages.get(shift.rows[0])?.body, 'Need logs')
  assert.equal(strip({ ...active, snooze: 10 }).messages.size, 0)
  const answered = strip({
    ...active,
    entries: [
      note(),
      { kind: 'user', text: 'Use staging logs', blockerId: 'a', steeringId: 'receipt' },
    ],
  })
  assert.equal(answered.messages.size, 0)
  const progress = strip({
    ...active,
    entries: [note(), note({ id: 'next', created: 4, kind: 'progress', body: 'Reading logs' })],
  })
  assert.deepEqual(
    progress.rows.map((r) => r.task),
    [1, 2],
  )
  assert.equal(progress.messages.get(progress.rows[1])?.body, 'Reading logs')
})

test('project strip falls back to session activity on ambiguous or mismatched routing', () => {
  const [session, post] = buildFeed(
    repo,
    [],
    [{ ...task, entries: [note({ kind: 'finding' })] }],
    [],
  )
  for (const patch of [
    { parent: 'other' },
    { channel: 'other' },
    { repo: 'other' },
    { author: 'other' },
    { task: 5 },
    { body: 'other' },
  ]) {
    assert.equal(shiftMessages([session], [{ ...post, ...patch }], []).messages.size, 0)
  }
  assert.equal(shiftMessages([session, session], [post], []).messages.size, 0)
  assert.equal(shiftMessages([session], [post, post], []).messages.size, 0)
  assert.equal(shiftMessages([session], [post, { ...post, id: 'other' }], []).messages.size, 0)
})

test('waiting shortcuts follow current work and reject stale, missing and conflicting routes', () => {
  const rows = buildFeed(repo, [topic, assignment], [active], [])
  const actions = attentionQueue(repo, rows, [active], [], 5)
  const pending = (items: Update[]) => waitingRequests(repo, items, actions, [])
  const question = actions[0].post
  assert.deepEqual(pending(rows), [
    { kind: 'answer', title: 'Lee', detail: 'Need logs', post: question },
  ])
  const owner = rows.find((r) => r.work)!
  for (const conflict of [
    rows.filter((row) => !row.work),
    rows.filter((row) => row.id !== topic.id),
    [...rows, topic],
    [...rows, question],
    [...rows, { ...owner, id: 'other' }],
    [...rows, { ...owner, id: 'other', work: { ...active, id: 91 } }],
    rows.map((row) => (row === owner ? { ...owner, parent: 'elsewhere' } : row)),
    rows.map((row) =>
      row === owner ? { ...owner, work: { ...active, job: 'replacement' } } : row,
    ),
    rows.map((row) => (row === question ? { ...question } : row)),
  ])
    assert.deepEqual(pending(conflict), [])
  assert.equal(pending([...rows, { ...topic, repo: 'foreign' }]).length, 1)
  assert.deepEqual(waitingRequests('foreign', rows, actions, []), [])
  const muted = { ...active, snooze: 10 }
  const hidden = buildFeed(repo, [topic, assignment], [muted], [])
  assert.deepEqual(
    waitingRequests(repo, hidden, attentionQueue(repo, hidden, [muted], [], 5), []),
    [],
  )
})

test('a completed goal question is routed to the exact journal message only until answered', () => {
  const work: Task = { ...active, following: false, goal: 'g', outcome: 'completed', entries: [] }
  const noteRow = note().teamUpdate!
  const goal = {
    id: 'g',
    repo,
    status: 'blocked',
    next: 'Builder',
    cycle: 1,
    steps: [
      {
        id: 2,
        job: 'second',
        role: 'Builder',
        agent: 'Lee',
        cycle: 1,
        outcome: 'completed',
        teamUpdates: [noteRow],
        blockerId: noteRow.id,
      },
    ],
  } as Goal
  const rows = buildFeed(repo, [], [work], [goal])
  const actions = attentionQueue(repo, rows, [work], [goal], 5)
  const pending = (goals: Goal[]) => waitingRequests(repo, rows, actions, goals)
  const [item] = pending([goal])
  assert.equal(item.kind, 'answer')
  assert.equal(item.post.id, 'team-update-a')
  assert.notEqual(item.post, actions[0].post)
  assert.deepEqual(pending([goal, goal]), [])
  assert.deepEqual(pending([{ ...goal, status: 'stopped' }]), [])
  assert.deepEqual(
    pending([
      {
        ...goal,
        guides: [
          { created: 4, job: 'second', blockerId: 'a', index: 0, receipt: 'one', thread: 'goal' },
        ],
      },
    ]),
    [],
  )
  const changed = { ...goal.steps[0], teamUpdates: [{ ...noteRow, body: 'other' }] }
  assert.deepEqual(pending([{ ...goal, steps: [changed] }]), [])
})

test('Team offers only the current, unsnoozed delivery or cancelled assignment', () => {
  for (const role of ['Reviewer', 'Tester', 'Builder'] as const) {
    const final = role === 'Reviewer'
    const outcome = final ? 'completed' : 'stopped'
    const work: Task = {
      ...task,
      following: false,
      goal: 'g',
      goalRole: role,
      goalCycle: 1,
      stage: 'Review',
      outcome,
    }
    const goal = {
      id: 'g',
      title: 'Price',
      repo,
      cycle: 1,
      slot: 0,
      next: role,
      write: true,
      status: final ? 'review' : 'blocked',
      visualReview: true,
      steps: [
        {
          id: 2,
          job: 'second',
          role,
          cycle: 1,
          slot: 0,
          outcome,
          cancellation: final ? undefined : 'cancelled',
        },
      ],
    } as Goal
    function digest(t: Task = work, g: Goal = goal) {
      const rows = buildFeed(repo, [], [t], [g])
      const actions = attentionQueue(repo, rows, [t], [g], 5)
      return waitingRequests(repo, rows, actions, [g])
    }
    const items = digest()
    assert.deepEqual(
      items.map((i) => i.kind),
      [final ? 'review' : role === 'Builder' ? 'inspect' : 'retry'],
    )
    if (final) {
      assert.equal(items[0].detail, 'Check visual proof')
      const review = { ...goal, budget: 2 }
      const changes: Task = { ...work, decision: 'Changes requested', feedback: 'Check cents' }
      assert.equal(digest(changes, review)[0]?.detail, 'Review changes for cycle 2')
      assert.deepEqual(digest({ ...changes, snooze: 6 }, review), [])
      assert.deepEqual(digest({ ...changes, feedback: '' }, review), [])
      assert.deepEqual(digest(changes, { ...review, budget: 1 }), [])
      const saved: Goal = {
        ...review,
        cycle: 2,
        next: 'Builder',
        slot: 1,
        status: 'paused',
        feedback: ['Changes requested on SF-2 · Cycle 1\nCheck cents'],
        guides: [
          {
            thread: 'goal',
            revision: true,
            index: 0,
            job: 'second',
            receipt: crypto.randomUUID(),
            created: 1,
          },
        ],
      }
      assert.equal(digest(changes, saved)[0]?.detail, 'Resume saved cycle 2')
      for (const patch of [
        { next: 'Lead' as const },
        { slot: 0 },
        { feedback: ['wrong session'] },
        { guides: [] },
        { status: 'running' as const },
      ])
        assert.deepEqual(digest(changes, { ...saved, ...patch }), [])
    }
    for (const patch of [
      { goalCycle: 2 },
      { following: true },
      { stage: 'Done' },
      { snooze: 6 },
      { decision: 'Approved' },
      { job: 'other' },
    ])
      assert.deepEqual(digest({ ...work, ...patch } as Task), [])
    assert.deepEqual(digest(work, { ...goal, status: 'stopped' }), [])
    assert.deepEqual(digest(work, { ...goal, steps: [...goal.steps, ...goal.steps] }), [])
    assert.deepEqual(digest(work, { ...goal, cycle: 2 }), [])
    if (!final) assert.deepEqual(digest(work, { ...goal, slot: 1 }), [])
    if (!final)
      assert.deepEqual(
        digest(work, { ...goal, steps: [{ ...goal.steps[0], cancellation: undefined }] }),
        [],
      )
  }
})

test('the opening assignment stays put while the agent posts and finishes a reply', () => {
  const message = 'I reproduced the timeout on the last batch.'
  const entry = note({ kind: 'finding', body: message })
  const assistant = { kind: 'assistant' as const, text: message }
  const view = (t: Task) => buildFeed(repo, [], [t], [])
  for (const snapshot of [
    task,
    { ...task, entries: [assistant] },
    { ...task, entries: [entry, assistant] },
    { ...task, entries: [entry, assistant], following: false },
    {
      ...task,
      entries: [entry, { ...assistant, text: 'Full transcript report.' }],
      following: false,
    },
  ]) {
    const rows = view(snapshot)
    assert.equal(rows[0].body, task.title)
    if (snapshot.entries.includes(entry))
      assert.deepEqual(
        rows.slice(1).map((r) => r.body),
        [message],
      )
  }
  const noNote = view({ ...task, entries: [assistant], following: false })
  assert.equal(noNote[0].body, task.title + '\n\n' + message)
})

test('only a distinct completed result attaches to the latest current session note', () => {
  const first = note({ kind: 'finding', body: 'Reproduced.' })
  const last = note({ kind: 'handoff', id: 'handoff', body: 'Check the patch.', created: 99 })
  const final = { kind: 'assistant' as const, text: 'Verified both cases.' }
  const done: Task = {
    ...task,
    following: false,
    outcome: 'completed',
    entries: [first, last, final],
  }
  const results = (patch: Partial<Task>) =>
    buildFeed(repo, [], [{ ...done, ...patch }], []).filter((r) => r.sessionResult)
  assert.deepEqual(
    results({}).map((r) => [r.body, r.sessionResult]),
    [[last.text, final.text]],
  )
  for (const patch of [
    { following: true },
    { outcome: 'interrupted' as const },
    { outcome: 'failed' as const },
    { entries: [first, last, { ...final, streaming: true }] },
    { entries: [first, last, { ...final, text: ' Reproduced. ' }] },
    { entries: [first, last, { ...final, text: last.text }] },
    { entries: [first, final, last] },
    { entries: [note(), final] },
    { entries: [first, last, final, { kind: 'tool' as const, text: 'pnpm test' }] },
    { entries: [first, last, final, { kind: 'user' as const, text: 'Try again' }] },
    { entries: [first, last, { ...final, text: task.title }] },
    { outcome: 'stopped' as const },
    { job: 'resumed', base: 2 },
    { goal: 'other' },
  ])
    assert.deepEqual(results(patch), [])
})

test('two resumed answers stay with their own note through a third running or interrupted turn', () => {
  const turn = (job: string, prior?: Task): Task => {
    const prefix = [...(prior?.entries ?? []), sessionPrompt('Start ' + job, prior)]
    return {
      ...task,
      job,
      following: false,
      outcome: 'completed',
      base: prefix.length,
      entries: [
        ...prefix,
        note({ job, id: job, kind: 'finding', body: 'Same finding.' }),
        { kind: 'assistant', text: 'Result ' + job },
      ],
    }
  }
  const first = turn('first')
  const second = turn('second', first)
  const third = turn('third', second)
  const answers = (work: Task) =>
    buildFeed(repo, [], [work], [])
      .filter((p) => p.sessionResult)
      .map((p) => [p.id, p.sessionResult])
  const previous = [
    ['team-update-first', 'Result first'],
    ['team-update-second', 'Result second'],
  ]
  assert.deepEqual(answers({ ...third, following: true, outcome: 'running' }), previous)
  assert.deepEqual(answers({ ...third, outcome: 'interrupted' }), previous)
  assert.deepEqual(answers(third), [...previous, ['team-update-third', 'Result third']])
  const entries = third.entries.slice()
  const prompt = entries[6]
  for (const previousResult of [
    undefined,
    entries[3].previousResult,
    { ...prompt.previousResult!, index: 2 },
    { ...prompt.previousResult!, note: 'first' },
    { ...prompt.previousResult!, job: 'first' },
  ]) {
    entries[6] = { ...prompt, previousResult }
    assert.deepEqual(
      answers({ ...third, following: true, entries: entries.slice() }),
      previous.slice(0, 1),
    )
  }
  assert.equal(sessionPrompt('retry', { ...first, outcome: 'failed' }).previousResult, undefined)
})

test('a turn without a Team note replies once, keeps the assignment stable and survives follow-ups', () => {
  const first: Task = {
    ...task,
    following: false,
    outcome: 'completed',
    base: 1,
    entries: [
      sessionPrompt('Private brief'),
      { kind: 'assistant', text: 'First result', time: new Date(10).toISOString() },
    ],
  }
  const second: Task = {
    ...first,
    job: 'third',
    profile: 'Sam',
    base: 3,
    entries: [
      ...first.entries,
      sessionPrompt('Private follow-up', first),
      { kind: 'assistant', text: 'Second result', time: new Date(20).toISOString() },
    ],
  }
  const rows = (t: Task) => buildFeed(repo, [], [t], [])
  assert.deepEqual(
    rows(first).map((p) => p.body),
    [task.title, 'First result'],
  )
  const history = rows({ ...second, following: true, outcome: 'running' })
  assert.deepEqual(
    history.map((p) => p.body),
    [task.title, 'First result'],
  )
  assert.deepEqual(history[1], rows(first)[1])
  const finished = rows(second)
  assert.deepEqual(
    finished.map((p) => p.body),
    [task.title, 'First result', 'Second result'],
  )
  assert.deepEqual(
    finished.slice(1).map((p) => [p.author, p.parent, p.created]),
    [
      ['Lee', 'session-2', 10],
      ['Sam', 'session-2', 20],
    ],
  )
  assert.equal(notices(finished).length, 1)
  assert.deepEqual(
    rows({ ...second, outcome: 'failed' }).map((p) => p.body),
    [task.title, 'First result'],
  )
  assert.deepEqual(
    rows({ ...second, entries: [...second.entries, { kind: 'tool', text: 'pnpm test' }] }).map(
      (p) => p.body,
    ),
    [task.title, 'First result'],
  )
})

test('resumed handoffs preserve earlier peer reactions only on the pinned discussion', () => {
  const handoff = {
    discussion: topic.id,
    attempt: 'one',
    channel: topic.channel,
    topic: topic.body,
    turn: 1,
    limit: 2,
    from: 'You',
  }
  const owner = {
    ...task,
    handoff,
    entries: [note({ kind: 'finding', body: 'Refresh loses focus.' })],
  }
  const peer: Task = {
    ...task,
    id: 3,
    job: 'peer',
    profile: 'Ari',
    handoff: { ...handoff, turn: 2, from: 'Lee' },
    entries: [
      note({
        id: 'b',
        source: 3,
        job: 'peer',
        author: 'Ari',
        created: 4,
        replyTo: 'a',
        kind: 'reaction',
        body: '👍',
      }),
      note({
        id: 'c',
        source: 3,
        job: 'peer',
        author: 'Ari',
        created: 5,
        replyTo: 'a',
        kind: 'finding',
        body: 'Confirmed at 320px.',
      }),
    ],
  }
  const resume = (t: Task) => {
    const entries = [...t.entries, sessionPrompt('Follow up', t)]
    return { ...t, job: t.job + 'next', entries, base: entries.length }
  }
  const render = (a: Task, b: Task) => buildFeed(repo, [topic], [a, b], []).filter((r) => r.reply)
  for (const [a, b] of [
    [owner, peer],
    [resume(owner), peer],
    [owner, resume(peer)],
    [resume(owner), resume(resume(peer))],
  ]) {
    const rows = render(a, b)
    assert.deepEqual(
      rows.map((r) => r.body),
      ['Refresh loses focus.', 'Confirmed at 320px.'],
    )
    assert.deepEqual(rows[0].reactions, [{ author: 'Ari', body: '👍' }])
  }
  const resumed = resume(peer)
  const pin = resumed.entries.at(-1)!.previousTeam!
  for (const mismatch of [
    { discussion: 'other' },
    { channel: 'other' },
    { job: 'other' },
    { notes: [] },
  ]) {
    resumed.entries.at(-1)!.previousTeam = { ...pin, ...mismatch }
    assert.equal(render(owner, resumed)[0].reactions, undefined)
  }
})
