import test from 'node:test'
import assert from 'node:assert/strict'
import { stateChange } from '../shared/contracts.ts'
import { needsTaskSave, patchTask } from '../src/tasks/taskCollection.ts'
import type { PatchNote, Task } from '../src/tasks/types.ts'
import {
  changeThread,
  threadState,
  replyLimit,
  type ThreadAction,
} from '../src/transcript/replyDraft.ts'
import { reviewDecision } from '../src/transcript/delivery.ts'
import { reviewDraft } from '../src/transcript/threads.ts'

const note: PatchNote = {
  id: 'n',
  path: 'ledger.ts',
  index: 0,
  resolved: false,
  body: 'Check total',
  replies: [{ id: 'old', body: 'Original feedback', created: 1 }],
}
const other = { ...note, index: 1, id: 'n2', resolved: true }
const initial: Task = {
  id: 9,
  repo: 'local',
  title: 'Delivery',
  source: 'Codex',
  agent: 'Codex',
  stage: 'Review',
  seconds: 0,
  branch: 'main',
  entries: [{ kind: 'diff', text: note.path, detail: 'patch' }],
  comments: [note, other],
  decision: 'Changes requested',
}
function apply(task: Task, action: ThreadAction) {
  const patch = changeThread(task, task.comments![0], action)
  assert.ok(patch)
  const [next] = patchTask([task], task.id, patch)
  assert.ok(needsTaskSave([task], [next]))
  return next
}
const post = { type: 'post', id: 'posted', created: 3 } as const
const body = '  private draft\nsecond line  '
test('the workspace rejects malformed review marks and invalid draft data', () => {
  const valid = 'e'.repeat(64)
  function accepts(patchId: string, replyDraft: unknown, mark = valid) {
    return stateChange.safeParse({
      key: 'tasks',
      value: [
        { ...initial, reviewedPatches: [mark], comments: [{ ...note, patchId, replyDraft }] },
      ],
    }).success
  }
  assert.ok(accepts(valid, body))
  assert.ok(!accepts(valid, true))
  assert.ok(!accepts(valid, 'x'.repeat(replyLimit + 1)))
  assert.ok(!accepts('not-a-patch', body))
  assert.ok(!accepts(valid, body, ''))
})
test('reply survives task serialization without appearing in Codex feedback until explicitly posted', () => {
  const draft = apply(initial, { type: 'edit', body })
  assert.equal(draft.comments![1], other)
  assert.equal(draft.decision, initial.decision)
  const saved = stateChange.parse(JSON.parse(JSON.stringify({ key: 'tasks', value: [draft] })))
  assert.ok(saved.key === 'tasks')
  const loaded = saved.value[0] as Task
  const thread = loaded.comments![0]
  assert.equal(threadState(loaded, thread), 'draft')
  assert.equal(thread.replyDraft, body)
  assert.equal(reviewDraft(loaded), reviewDraft(initial))
  assert.equal(changeThread(loaded, thread, { type: 'resolve' }), undefined)
  const posted = apply(loaded, post)
  assert.equal(posted.comments![0].replyDraft, undefined)
  assert.deepEqual(posted.comments![0].replies, [
    ...note.replies!,
    { id: post.id, created: post.created, body: body.trim() },
  ])
  assert.ok(reviewDraft(posted).includes(body.trim()))
  assert.equal(posted.decision, undefined)
  assert.equal(changeThread(posted, posted.comments![0], post), undefined)
  assert.equal(apply(posted, { type: 'resolve' }).comments![0].resolved, true)
})
test('stale actions cannot discard or send a newer reply, explicit discard preserves existing feedback', () => {
  const first = apply(initial, { type: 'edit', body })
  const second = apply(first, { type: 'edit', body: 'Different draft' })
  for (const action of [post, { type: 'discard' }, { type: 'resolve' }] as const)
    assert.equal(changeThread(second, first.comments![0], action), undefined)
  const discarded = apply(second, { type: 'discard' })
  assert.equal(discarded.comments![0].replyDraft, undefined)
  assert.equal(discarded.comments![0].replies, note.replies)
  assert.equal(discarded.decision, initial.decision)
  assert.equal(reviewDraft(discarded), reviewDraft(initial))
})
test('resolved drafts require reopen, locked tasks and empty replies reject submission', () => {
  const restored = { ...initial, comments: [{ ...note, replyDraft: body, resolved: true }] }
  assert.equal(changeThread(restored, restored.comments[0], post), undefined)
  assert.equal(reviewDraft(restored), '')
  const reopened = apply(restored, { type: 'reopen' })
  assert.equal(reopened.comments![0].replyDraft, body)
  for (const patch of [{ stage: 'Done' }, { following: true }, { source: 'Transcript' }] as const) {
    const locked = { ...reopened, ...patch }
    assert.equal(threadState(locked, locked.comments![0]), 'locked')
    assert.equal(changeThread(locked, locked.comments![0], post), undefined)
    assert.equal(changeThread(locked, locked.comments![0], { type: 'discard' }), undefined)
  }
  const blank = apply(initial, { type: 'edit', body: '  ' })
  assert.equal(changeThread(blank, blank.comments![0], post), undefined)
  assert.equal(
    changeThread(initial, note, { type: 'edit', body: 'x'.repeat(replyLimit + 1) }),
    undefined,
  )
})
test('a restored reply blocks approval even if its thread is already resolved', () => {
  const task: Task = {
    ...initial,
    comments: [{ ...note, resolved: true, replyDraft: body }],
    acceptance: [{ text: 'tests', done: true }],
    evidence: 'passed',
    outcome: 'completed',
  }
  const decision = reviewDecision(task, 0, [])
  assert.ok(decision.phase === 'blocked')
  assert.equal(decision.target, 'comments')
  assert.equal(reviewDecision(apply(task, { type: 'discard' }), 0, []).phase, 'ready')
})
