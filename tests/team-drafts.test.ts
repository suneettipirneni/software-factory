import { randomUUID } from 'node:crypto'
import { draftAnswer, threadQuestions } from '../src/team/blockerAnswer.ts'
import { buildFeed } from '../src/team/feed.ts'
import type { Task } from '../src/tasks/types.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { stateChange, type TeamDraft } from '../shared/contracts.ts'
import {
  possiblePost,
  saveReceipt,
  delivery,
  draftId,
  draftParent,
  loadDrafts,
  updateDrafts,
} from '../src/team/drafts.ts'
import { planMerge } from '../src/workspace/mergeRecords.ts'
import { writeQueue } from '../src/workspace/writeQueue.ts'

const channel = { repo: 'a/b', channel: 'engineering' }
const thread = { ...channel, parent: 'parent/1' }
function edit(
  rows: TeamDraft[],
  target: typeof channel & { parent?: string },
  body: string,
  locations?: string[],
) {
  const result = updateDrafts(rows, { type: 'edit', target, body, locations }, 100)
  assert.ok(result.phase === 'changed')
  return result.rows
}
test('scope and attachment identity survive transport, whitespace and removed locations never occupy storage', () => {
  assert.notEqual(
    draftId(thread),
    draftId({ repo: 'a', channel: 'b', parent: 'engineering/parent/1' }),
  )
  const draft = edit([], channel, 'Review "src/a.ts#L4" and "src/b.ts"', [
    'src/a.ts#L4',
    'src/b.ts',
  ])
  const both = edit(draft, thread, 'unfinished reply')
  const project = edit(both, { ...channel, repo: 'other' }, 'unrelated')
  const raw = stateChange.parse({ key: 'teamDrafts', value: project })
  assert.ok(raw.key === 'teamDrafts')
  const rows = loadDrafts(raw.value)
  assert.equal(rows.length, 3)
  const changed = edit(rows, channel, 'Keep "src/a.ts#L4"')
  assert.deepEqual(changed[0].locations, ['src/a.ts#L4'])
  assert.equal(changed[1].repo, 'other')
  assert.equal(changed[2].body, 'unfinished reply')
  assert.equal(changed[0].updated, 101)
  assert.equal(edit(changed, channel, '  \n ').length, 2)
  assert.deepEqual(loadDrafts([{ ...draft[0], body: 'plain' }])[0].locations, undefined)
})
test('a proposal draft survives reload without retargeting a newer offer or another channel', () => {
  const make = (rows: TeamDraft[], proposalId: string) =>
    updateDrafts(rows, { type: 'edit', target: thread, body: 'Go ahead', proposalId }, 200)
  const first = make([], 'first')
  assert.equal(first.phase, 'changed')
  const saved = stateChange.parse({ key: 'teamDrafts', value: first.rows })
  assert.equal(saved.key, 'teamDrafts')
  const restored = loadDrafts(saved.value)
  const changed = make(restored, 'second')
  assert.equal(changed.phase, 'changed')
  assert.equal(changed.rows[0].proposalId, 'first')
  const moved = updateDrafts(changed.rows, { type: 'move', draft: changed.rows[0] }, 201)
  assert.equal(moved.phase, 'changed')
  assert.equal(moved.rows[0].proposalId, undefined)
  const unrelated = make(edit([], thread, 'Original topic'), 'second')
  assert.equal(unrelated.phase, 'changed')
  assert.equal(unrelated.rows[0].proposalId, undefined)
})
test('orphan replies can move explicitly, never across projects or over channel edits', () => {
  const rows = edit([], thread, 'reply')
  const draft = rows[0]
  const post = { ...channel, id: thread.parent, author: 'You', created: 1, body: 'question' }
  assert.equal(draftParent(thread, [{ ...post, repo: 'other' }]), undefined)
  assert.equal(draftParent(thread, [post]), post)
  const move = { type: 'move', draft } as const
  assert.equal(updateDrafts(edit(rows, channel, 'keep'), move, 101).phase, 'rejected')
  const moved = updateDrafts(rows, move, 101)
  assert.ok(moved.phase === 'changed')
  assert.equal(moved.rows[0].id, draftId(channel))
  assert.equal(moved.rows[0].body, 'reply')
  assert.equal(moved.rows[0].parent, undefined)
})
test('reject overflow without evicting other projects, permit existing edits at capacity', () => {
  const full = Array.from(
    { length: 200 },
    (_, i) => edit([], { ...channel, repo: String(i) }, 'private')[0],
  )
  assert.equal(
    updateDrafts(full, { type: 'edit', target: channel, body: 'extra' }, 1).phase,
    'rejected',
  )
  assert.equal(edit(full, full[10], 'replacement').length, 200)
  assert.equal(
    updateDrafts([], { type: 'edit', target: channel, body: 'a'.repeat(9001) }, 2).phase,
    'rejected',
  )
})
test('newer edits survive late acknowledgements and stale discard actions', () => {
  const original = edit([], thread, 'v1')
  const revised = edit(original, thread, 'v2')
  for (const type of ['posted', 'discard'] as const)
    assert.equal(updateDrafts(revised, { type, draft: original[0] }, 1).phase, 'rejected')
  assert.deepEqual(updateDrafts(revised, { type: 'posted', draft: revised[0] }, 2), {
    phase: 'changed',
    rows: [],
  })
  const draft = original[0]
  const posting = delivery(undefined, { type: 'post', draft })!
  assert.equal(delivery(posting, { type: 'post', draft }), posting)
  assert.equal(delivery(posting, { type: 'saved', draft: revised[0] }), posting)
  const retry = delivery(posting, { type: 'failed', draft })!
  assert.equal(retry.phase, 'retry')
  assert.equal(delivery(retry, { type: 'saved', draft }), retry)
  assert.equal(
    delivery(delivery(retry, { type: 'retry', draft }), { type: 'saved', draft }),
    undefined,
  )
})
test('two-window merge combines distinct scopes and escalates competing text', () => {
  const a = edit([], channel, 'mine')
  assert.equal(planMerge('teamDrafts', [], a, edit([], thread, 'independent')).phase, 'mergeable')
  assert.equal(planMerge('teamDrafts', [], a, edit([], channel, 'theirs')).phase, 'manual')
})
test('failed post writes cannot be acknowledged until the journal is flushed', async () => {
  let reject = true
  const writes: string[] = []
  const queue = writeQueue(
    async ({ key }) => {
      if (reject && key === 'team') throw Error('unavailable')
      writes.push(key)
    },
    () => {},
  )
  queue.enqueue({ key: 'teamDrafts', value: edit([], thread, 'keep') })
  queue.enqueue({ key: 'team', value: [] })
  await assert.rejects(queue.flush())
  assert.deepEqual(writes, ['teamDrafts'])
  reject = false
  await queue.flush()
  queue.enqueue({ key: 'teamDrafts', value: [] })
  await queue.flush()
  assert.deepEqual(writes, ['teamDrafts', 'team', 'teamDrafts'])
})

test('a matching persisted message warns only for the same destination and current draft', () => {
  const draft = edit([], thread, 'possible duplicate')[0]
  const post = { ...thread, id: 'post', body: draft.body, author: 'You', created: draft.updated }
  assert.equal(possiblePost(draft, [post]), true)
  const guided = { ...post, body: 'Guidance after SF-120 → Tester\n\n' + draft.body }
  assert.equal(possiblePost(draft, [guided]), true)
  assert.equal(possiblePost(draft, [{ ...guided, body: guided.body + ' edit' }]), false)
  for (const patch of [
    { created: 1 },
    { author: 'Quinn' },
    { parent: undefined },
    { repo: 'other' },
    { channel: 'other' },
  ]) {
    assert.equal(possiblePost(draft, [{ ...post, ...patch }]), false)
  }
})

test('save confirmations expire only for the matching snapshot and clear on editing', () => {
  const first = edit([], channel, 'one')[0]
  const second = edit([], channel, 'two')[0]
  const receipt = saveReceipt(saveReceipt(undefined, { type: 'saved', draft: first }), {
    type: 'saved',
    draft: second,
  })
  assert.equal(saveReceipt(receipt, { type: 'expired', draft: first }), second)
  assert.equal(saveReceipt(receipt, { type: 'edited', id: draftId(thread) }), second)
  assert.equal(saveReceipt(receipt, { type: 'edited', id: second.id }), undefined)
  assert.equal(saveReceipt(receipt, { type: 'expired', draft: second }), undefined)
})

const answerTo = {
  id: randomUUID(),
  job: randomUUID(),
  source: 10,
  repo: thread.repo,
  kind: 'blocker' as const,
  created: 10,
  author: 'Sam',
  body: 'Should this fail?',
}
test('draft question identity survives editing and clears on detach or move, stale retargets are rejected', () => {
  const [draft] = edit([], thread, 'No')
  const result = updateDrafts([draft], { type: 'address', draft, answerTo }, 100)
  assert.ok(result.phase === 'changed')
  const changed = edit(result.rows, thread, 'No, skip it')
  const parsed = stateChange.parse({ key: 'teamDrafts', value: changed })
  assert.ok(parsed.key === 'teamDrafts')
  const [saved] = loadDrafts(parsed.value)
  assert.deepEqual(saved.answerTo, answerTo)
  assert.equal(updateDrafts([saved], { type: 'address', draft }, 120).phase, 'rejected')
  for (const type of ['move', 'address'] as const) {
    const cleared = updateDrafts([saved], { type, draft: saved }, 120)
    assert.ok(cleared.phase === 'changed')
    assert.equal(cleared.rows[0].answerTo, undefined)
    assert.equal(cleared.rows[0].body, saved.body)
  }
  for (const patch of [
    { parent: undefined },
    { repo: 'other' },
    { answerTo: { ...answerTo, kind: 'finding' } },
  ]) {
    assert.equal(
      stateChange.safeParse({ key: 'teamDrafts', value: [{ ...saved, ...patch }] }).success,
      false,
    )
  }
})
test('resume requires the exact unanswered question in the original thread', () => {
  const task: Task = {
    repo: thread.repo,
    id: answerTo.source,
    job: answerTo.job,
    profile: answerTo.author,
    stage: 'Building',
    title: 'Fix',
    agent: 'Codex',
    source: 'Codex',
    seconds: 1,
    branch: 'main',
    following: true,
    entries: [{ kind: 'status', teamUpdate: answerTo, text: answerTo.body }],
  }
  const rows = buildFeed(thread.repo, [], [task], [])
  const root = rows.find((r) => !!r.work)!
  const questions = threadQuestions(root, [task], rows)
  const [original] = edit(
    [],
    { repo: root.repo, channel: root.channel, parent: root.id },
    'My answer',
  )
  const draft = { ...original, answerTo }
  const idle = { phase: 'idle' } as const
  assert.equal(draftAnswer(original, questions, idle).phase, 'none')
  assert.equal(draftAnswer(draft, questions, idle).phase, 'resume')
  assert.equal(
    draftAnswer(draft, questions, { phase: 'answering', id: answerTo.id }, task).phase,
    'active',
  )
  assert.equal(draftAnswer(draft, new Map(), idle).phase, 'unavailable')
  for (const patch of [
    { created: 11 },
    { source: 12 },
    { body: 'Changed' },
    { author: 'Alex' },
    { job: randomUUID() },
    { id: randomUUID() },
    { replyTo: randomUUID() },
  ]) {
    assert.equal(
      draftAnswer({ ...draft, answerTo: { ...answerTo, ...patch } }, questions, idle).phase,
      'unavailable',
    )
  }
  for (const patch of [{ repo: 'elsewhere' }, { channel: 'different' }, { parent: 'other' }]) {
    assert.equal(draftAnswer({ ...draft, ...patch }, questions, idle).phase, 'unavailable')
  }
})

const question = { id: 'root', author: 'You', created: 5, body: 'What changed?' }
const quote = { id: 'answer', author: 'Builder', created: 6, body: 'Parser' }
const linked = { phase: 'linked', profile: 'build', quote, parent: question.id } as const
const waiting = { phase: 'waiting', profile: 'build', attempt: randomUUID(), question } as const
const follow = { type: 'edit', target: channel, body: 'Why?' } as const

test('channel continuation survives transport and edits until explicitly cleared or detached', () => {
  for (const continuation of [linked, waiting, { ...waiting, parent: 'earlier' }]) {
    const initial = updateDrafts([], { ...follow, continuation }, 1)
    assert.equal(initial.phase, 'changed')
    const wire = JSON.parse(JSON.stringify({ key: 'teamDrafts', value: initial.rows }))
    const saved = stateChange.parse(wire)
    assert.ok(saved.key === 'teamDrafts')
    const rows = edit(loadDrafts(saved.value), channel, 'Why did this change?')
    const draft = rows[0]
    assert.deepEqual(draft.continuation, continuation)
    assert.equal(edit(rows, { ...channel, repo: 'other' }, 'Why?')[0].continuation, undefined)
    for (const event of [
      { ...follow, continuation: null },
      { type: 'address', draft },
    ] as const) {
      const cleared = updateDrafts(rows, event, 2)
      assert.equal(cleared.phase, 'changed')
      assert.equal(cleared.rows[0].continuation, undefined)
    }
    const orphan = { ...draft, ...thread, id: draftId(thread) }
    const moved = updateDrafts([orphan], { type: 'move', draft: orphan }, 2)
    assert.equal(moved.phase, 'changed')
    assert.equal(moved.rows[0].continuation, undefined)
  }
})

test('changing a continuation invalidates late actions even with identical text', () => {
  const original = updateDrafts([], { ...follow, continuation: waiting }, 10)
  assert.equal(original.phase, 'changed')
  const next = updateDrafts(original.rows, { ...follow, continuation: linked }, 10)
  assert.equal(next.phase, 'changed')
  assert.equal(next.rows[0].updated, 11)
  for (const type of ['posted', 'discard', 'address'] as const)
    assert.equal(updateDrafts(next.rows, { type, draft: original.rows[0] }, 11).phase, 'rejected')
  assert.deepEqual(next.rows[0].continuation, linked)
  assert.equal(planMerge('teamDrafts', [], original.rows, next.rows).phase, 'manual')
})

test('continuations reject conflicting destinations and malformed snapshots before persistence', () => {
  const draft = edit([], channel, 'Why?')[0]
  for (const patch of [
    { parent: 'reply' },
    { parent: '' },
    { channel: '@build' },
    { channel: 'not public' },
    { quoted: quote },
    { answerTo },
    { continuation: { ...linked, phase: 'unknown' } },
    { continuation: { ...linked, parent: undefined } },
    { continuation: { ...linked, profile: '' } },
    { continuation: { ...linked, quote: { ...quote, body: 'a'.repeat(1801) } } },
    { continuation: { ...waiting, attempt: 'invalid' } },
    { continuation: { ...waiting, quote } },
    { continuation: { ...waiting, question: { ...question, extra: true } } },
  ]) {
    const row = { ...draft, continuation: linked, ...patch }
    assert.equal(stateChange.safeParse({ key: 'teamDrafts', value: [row] }).success, false)
    const event = {
      ...follow,
      target: row,
      continuation: row.continuation as TeamDraft['continuation'],
      quoted: row.quoted,
      answerTo: row.answerTo,
    }
    assert.equal(updateDrafts([], event, 1).phase, 'rejected')
  }
})

test('alternating conversations preserve steering versions through reload and require explicit retargeting', () => {
  let rows: TeamDraft[] = []
  for (const [target, goalTarget] of [
    [channel, 'first'],
    [thread, 'second'],
  ] as const) {
    const edit = updateDrafts(
      rows,
      { type: 'edit', target, body: 'Add tests for ' + goalTarget, goalTarget },
      1,
    )
    assert.ok(edit.phase === 'changed')
    rows = edit.rows
  }
  const wire = stateChange.parse({ key: 'teamDrafts', value: rows })
  assert.ok(wire.key === 'teamDrafts')
  const restored = loadDrafts(wire.value)
  const changed = updateDrafts(
    restored,
    { type: 'edit', target: channel, body: 'Add mobile tests', goalTarget: 'replacement' },
    2,
  )
  assert.ok(changed.phase === 'changed')
  assert.deepEqual(
    changed.rows.map((row) => row.goalTarget),
    ['first', 'second'],
  )
  assert.equal(
    updateDrafts(changed.rows, { type: 'target', draft: restored[1], goalTarget: 'replacement' }, 3)
      .phase,
    'rejected',
  )
  const confirmed = updateDrafts(
    changed.rows,
    { type: 'target', draft: changed.rows[0], goalTarget: 'replacement' },
    4,
  )
  assert.ok(confirmed.phase === 'changed')
  assert.equal(confirmed.rows[0].goalTarget, 'replacement')
  assert.equal(confirmed.rows[0].body, 'Add mobile tests')
  assert.deepEqual(confirmed.rows[1], restored[0])
})

test('staffing takes precedence over an offer, keeps its target, and respects Just chat', () => {
  let rows: TeamDraft[] = []
  function type(body: string, goalTarget?: string) {
    const result = updateDrafts(
      rows,
      {
        type: 'edit',
        target: channel,
        body,
        proposalId: 'old-offer',
        goalTarget,
      },
      1,
    )
    assert.equal(result.phase, 'changed')
    rows = result.rows
    return rows[0]
  }
  assert.equal(type('Add more agent').proposalId, 'old-offer')
  assert.equal(type('Add more agents', 'original').goalTarget, 'original')
  assert.equal(rows[0].proposalId, undefined)
  assert.equal(type('Add more agents!', 'replacement').goalTarget, 'original')
  const chat = updateDrafts(rows, { type: 'target', draft: rows[0] }, 2)
  assert.equal(chat.phase, 'changed')
  const saved = stateChange.parse({ key: 'teamDrafts', value: chat.rows })
  assert.ok(saved.key === 'teamDrafts')
  rows = loadDrafts(saved.value)
  type('Pull in more specialist')
  assert.equal(type('Pull in more specialists', 'replacement').goalTarget, undefined)
  assert.equal(rows[0].proposalId, undefined)
})
