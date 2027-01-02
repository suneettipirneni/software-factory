import assert from 'node:assert/strict'
import test from 'node:test'
import { teamPost, type TeamPost } from '../shared/contracts.ts'
import { threadBrief } from '../shared/discussionCheckpoint.ts'
import { channelAsk } from '../src/team/channelAsk.ts'
import { threadContext, selection, quoteReply } from '../src/team/threadAsk.ts'
import { checkpoint, recoverDiscussion, restoreTurn, replyPost } from '../src/team/recovery.ts'
import { existingThread, turnRequest } from '../src/team/discussion.ts'
import { discussionQuotes } from '../src/team/discussionQuotes.ts'
import type { Task } from '../src/tasks/types.ts'

const original: TeamPost = {
  id: 'plan',
  repo: 'cart',
  channel: 'general',
  author: 'Builder',
  created: 1,
  body: 'Test discounts',
}
const question: TeamPost = {
  ...original,
  id: 'question',
  author: 'You',
  parent: 'plan',
  body: '@Builder @Reviewer Which cases?',
  created: 20,
}
const history = Array.from({ length: 8 }, (_, i) => ({
  ...question,
  id: 'p' + i,
  created: i + 2,
  body: 'Case ' + i,
}))
const preview = (posts: TeamPost[]) => threadContext('cart', 'general', 'plan', posts)
function draft() {
  const view = preview([original, ...history])
  assert.equal(view.phase, 'ready')
  const ask = channelAsk(
    'cart',
    'general',
    question.body,
    ['Builder', 'Reviewer'].map((name) => ({
      id: name,
      name,
      kind: 'Agents',
      body: 'Read carefully',
    })),
    true,
    false,
  )
  assert.equal(ask.phase, 'ready')
  return {
    ...ask.plan,
    thread: { ...view.brief, messages: view.brief.messages.slice(0, 2) },
    root: question,
    turns: 0,
    attempt: crypto.randomUUID(),
  }
}

test('local replies stay out of automatic context unless explicitly quoted', () => {
  const note = { ...question, localOnly: true as const }
  const rows = [original, note]
  const view = preview(rows)
  assert.equal(view.phase, 'ready')
  assert.deepEqual(
    view.brief.messages.map((m) => m.id),
    [original.id],
  )
  const explicit = threadContext('cart', 'general', original.id, rows, quoteReply(note))
  assert.equal(explicit.phase, 'ready')
  assert.deepEqual(
    explicit.brief.messages.map((m) => m.id),
    [original.id, note.id],
  )
})

test('thread preview bounds excerpts, omits unrelated rows and fails closed on ambiguous identities', () => {
  const view = preview([
    original,
    ...history,
    { ...question, repo: 'other' },
    { ...question, channel: 'elsewhere' },
    { ...question, author: 'Factory' },
  ])
  assert.equal(view.phase, 'ready')
  assert.equal(view.omitted, 2)
  assert.deepEqual(
    view.brief.messages.map((p) => p.id),
    ['plan', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'],
  )
  for (const rows of [
    [original, original],
    [original, question, question],
    history,
    [{ ...original, parent: 'other' }],
  ])
    assert.equal(preview(rows).phase, 'unavailable')
  const long = preview([{ ...original, body: 'x'.repeat(1799) + '😀' }])
  assert.equal(long.phase, 'ready')
  assert.equal(long.brief.messages[0].body.length, 1799)
  assert.equal(long.brief.messages[0].clipped, true)
  assert.ok(
    !threadBrief.safeParse({
      ...view.brief,
      messages: [...view.brief.messages, view.brief.messages[0]],
    }).success,
  )
})

test('a changed preview cannot restore excluded replies through a stale toggle', () => {
  const brief = draft().thread
  const start = selection({ phase: 'automatic' }, { type: 'preview', brief })
  assert.equal(selection(start, { type: 'toggle', brief, id: 'plan' }), start)
  const selected = selection(start, { type: 'toggle', brief, id: 'p2' })
  assert.equal(selected.phase, 'chosen')
  assert.deepEqual(selected.excluded, ['p2'])
  const changed = { ...brief, messages: brief.messages.map((m) => ({ ...m, body: 'changed' })) }
  assert.equal(selection(selected, { type: 'preview', brief: changed }), selected)
  assert.equal(selection(selected, { type: 'toggle', brief: changed, id: 'p2' }), selected)
})

test('relaunch keeps the exact chosen excerpts, previous answer and targeted guidance in the original thread', () => {
  const turn = draft()
  assert.ok(existingThread(question, [question], 'cart', 'general', turn.thread))
  assert.equal(
    existingThread(question, [question, question], 'cart', 'general', turn.thread),
    undefined,
  )
  assert.equal(existingThread(question, [question], 'cart', 'general'), undefined)
  assert.equal(
    existingThread(question, [question], 'cart', 'general', { ...turn.thread, repo: 'elsewhere' }),
    undefined,
  )
  const first = turnRequest(turn, history)
  const job: Task = {
    ...first,
    id: 71,
    job: 'a',
    source: 'Codex',
    stage: 'Review',
    agent: 'Codex',
    entries: [{ kind: 'assistant', text: 'Try 20% off' }],
    branch: 'main',
    seconds: 12,
    outcome: 'completed',
  }
  const reply = replyPost(turn, job)
  assert.equal(reply.parent, 'plan')
  const next = { ...turn, turns: 1, previous: 71, attempt: crypto.randomUUID() }
  const saved = teamPost.parse({ ...question, discussion: checkpoint(next, { phase: 'paused' }) })
  const restored = restoreTurn(saved)!
  const posts = [
    original,
    ...history,
    saved,
    reply,
    { ...question, id: 'later', body: 'Private' },
    {
      ...question,
      id: 'guide',
      body: 'Include cents',
      guideFor: question.id,
      guideRecipient: 'Reviewer',
      guideAttempt: turn.attempt,
    },
    {
      ...question,
      id: 'old',
      body: 'Private',
      guideFor: question.id,
      guideRecipient: 'Reviewer',
      guideAttempt: crypto.randomUUID(),
    },
    {
      ...question,
      id: 'other',
      body: 'Private',
      guideFor: question.id,
      guideRecipient: 'Builder',
      guideAttempt: turn.attempt,
    },
  ]
  const second = turnRequest(restored, posts, [job])
  for (const request of [first, second]) {
    assert.match(request.prompt, /inspect the relevant local source/)
    assert.match(request.prompt, /Test discounts/)
    assert.match(request.prompt, /Case 2/)
    assert.doesNotMatch(request.prompt, /Case 3|Private/)
  }
  assert.match(second.prompt, /Independently check the previous answer/)
  assert.match(second.prompt, /Try 20% off/)
  assert.match(second.prompt, /Include cents/)
  assert.equal(recoverDiscussion(posts, [job]).state.phase, 'idle')
  for (const stale of [
    { ...job, job: 'new' },
    { ...job, profile: 'Changed' },
    { ...job, following: true },
  ])
    assert.throws(() => turnRequest(restored, posts, [stale]), /previous answer/)
  assert.throws(() => turnRequest(restored, [...posts, reply], [job]))
  assert.equal(restoreTurn({ ...saved, parent: 'other' }), undefined)
  assert.equal(
    restoreTurn({ ...saved, repo: 'other', discussion: { ...saved.discussion!, repo: 'other' } }),
    undefined,
  )
  const review: Task = {
    ...job,
    ...second,
    id: 72,
    job: 'b',
    entries: [{ kind: 'assistant', text: 'Confirmed' }],
  }
  const final = replyPost(next, review)
  const quotes = discussionQuotes('cart', [...posts, final], [job, review])
  assert.equal(quotes.get(reply), saved)
  assert.equal(quotes.get(final), reply)
})

test('a focused follow-up cannot restore ancestors excluded at an earlier handoff', () => {
  const excluded = { ...question, id: 'tester', body: 'Private diagnosis' }
  const note = { ...question, id: 'note', author: 'Tester', body: 'Regression found' }
  const request = teamPost.parse({
    ...question,
    quoted: quoteReply(note),
    contextIds: [original.id, note.id],
  })
  const result = { ...note, id: 'result', author: 'Builder', body: 'Checked' }
  const parents = new Map<TeamPost, TeamPost>([
    [note, excluded],
    [result, request],
  ])
  for (const focus of [request, result]) {
    const view = threadContext(
      'cart',
      'general',
      'plan',
      [original, excluded, note, request, result],
      focus,
      parents,
    )
    assert.equal(view.phase, 'ready')
    assert.deepEqual(
      view.brief.messages.map((m) => m.id),
      focus === request ? ['plan', 'note', 'question'] : ['plan', 'note', 'question', 'result'],
    )
  }
})
