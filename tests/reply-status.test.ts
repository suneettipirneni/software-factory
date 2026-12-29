import test from 'node:test'
import assert from 'node:assert/strict'
import { editPost, pendingReplies, replyLocation } from '../src/team/replyStatus.ts'
import { checkpoint } from '../src/team/recovery.ts'
import type { TeamPost } from '../shared/contracts.ts'
const root: TeamPost = {
  id: 'one',
  author: 'You',
  repo: 'web',
  channel: 'review',
  body: 'What changed?',
  created: 1,
}
const agent = { id: 'review', kind: 'Agents' as const, name: 'Reviewer', body: 'Review' }
const turn = {
  root,
  repo: 'web',
  askedIn: 'review',
  attempt: crypto.randomUUID(),
  turns: 0,
  limit: 1,
  speakers: [{ agent, assignments: [] }],
}
const post = { ...root, discussion: checkpoint(turn, { phase: 'paused' }) }
const request = { ...root, attempt: turn.attempt }

test('queued is a live claim on the exact paused message, never on a stale attempt or another project', () => {
  const items = (row: TeamPost) => pendingReplies('web', [row], [request]).get(row)
  assert.equal(items(post)?.phase, 'queued')
  assert.equal(items({ ...post, body: 'new' })?.phase, 'paused')
  assert.equal(
    items({
      ...post,
      discussion: checkpoint({ ...turn, attempt: crypto.randomUUID() }, { phase: 'paused' }),
    })?.phase,
    'paused',
  )
  assert.equal(
    items({ ...post, discussion: checkpoint(turn, { phase: 'uncertain' }) })?.phase,
    'uncertain',
  )
  assert.equal(
    items({ ...post, discussion: checkpoint(turn, { phase: 'admitting', canceled: false }) }),
    undefined,
  )
  assert.equal(items({ ...post, repo: 'other' }), undefined)
  assert.equal(pendingReplies('web', [post, post], []).size, 0)
  assert.equal(
    pendingReplies('web', [post, { ...post, repo: 'other' }], []).get(post)?.phase,
    'paused',
  )
})

test('jumping to an interrupted reply keeps public sends and direct messages in their timelines', () => {
  assert.deepEqual(replyLocation(post), { channel: 'review', focus: 'one' })
  assert.deepEqual(replyLocation({ ...root, channel: '@review' }), {
    channel: '@review',
    focus: 'one',
  })
  assert.deepEqual(replyLocation({ ...post, parent: 'earlier' }), {
    channel: 'review',
    parent: 'earlier',
    focus: 'one',
  })
  assert.deepEqual(replyLocation(root), { channel: 'review', parent: 'one', focus: 'one' })
})

test('dismissing a checkpoint cannot erase an identically numbered foreign or replacement message', () => {
  const other = { ...post, repo: 'elsewhere' }
  const rows = [other, post]
  const edited = editPost(rows, post, { discussion: undefined })
  assert.equal(edited[0], other)
  assert.equal(edited[1].discussion, undefined)
  assert.equal(editPost(edited, post, { reaction: true }), edited)
  const ambiguous = [post, { ...post }]
  assert.equal(editPost(ambiguous, post, { pinned: true }), ambiguous)
})

test('a queued thread reply is bound to the original frozen exchange and its project', () => {
  const parent = { ...root, id: 'topic' }
  const thread = {
    repo: 'web',
    channel: 'review',
    parent: parent.id,
    messages: [{ id: parent.id, author: 'You', body: parent.body, clipped: false }],
  }
  const discussion = checkpoint({ ...turn, thread }, { phase: 'paused' })
  const reply = { ...root, parent: parent.id, discussion }
  const claim = { ...request, thread: discussion.thread }
  const status = (rows: TeamPost[], q = claim) => pendingReplies('web', rows, [q]).get(reply)?.phase
  assert.equal(status([parent, reply]), 'queued')
  assert.equal(status([parent, reply], { ...claim, thread: undefined }), 'paused')
  assert.equal(
    status([parent, reply], { ...claim, thread: { ...thread, parent: 'other' } }),
    'paused',
  )
  assert.equal(status([reply]), undefined)
  assert.equal(status([{ ...parent, repo: 'other' }, reply]), undefined)
  assert.equal(status([parent, parent, reply]), undefined)
})
