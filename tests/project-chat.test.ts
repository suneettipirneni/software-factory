import { exchanges, previewExchange } from '../src/team/exchanges.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectChat } from '../src/team/projectChat.ts'
import type { Update } from '../src/team/feed.ts'

const root: Update = {
  repo: 'cart',
  id: 'thread',
  author: 'Factory',
  body: 'Checkout',
  channel: 'goals',
  created: 1,
  builder: { goal: 'checkout', phase: 'thread' },
}
function note(id: string, task: number, replyTo?: string): Update {
  const update = {
    author: 'Sam',
    source: task,
    repo: root.repo,
    id,
    job: 'job-' + task,
    kind: 'handoff' as const,
    body: 'Check cart',
    created: task,
    replyTo,
  }
  return {
    repo: root.repo,
    id: 'team-update-' + id,
    author: update.author,
    channel: root.channel,
    parent: root.id,
    task,
    body: update.body,
    created: task,
    reply: { type: 'note', update, state: 'current' },
  }
}
test('project chat only links unique earlier messages in the same project and thread', () => {
  const a = note('a', 10),
    b = note('b', 11, 'a')
  const feed = projectChat('cart', [root, a, b])
  assert.deepEqual(feed.mirrors, [a, b])
  assert.equal(feed.quotes.get(b), a)
  assert.deepEqual(feed.answers.get(a), [b])
  const c = note('c', 12, 'a')
  assert.deepEqual(projectChat('cart', [root, a, b, c]).answers.get(a), [b, c])
  assert.equal(projectChat('other', [root, a, b]).mirrors.length, 0)
  for (const rows of [
    [root, a, a, b],
    [root, root, a, b],
    [root, { ...a, parent: 'other' }, b],
    [root, { ...a, channel: 'engineering' }, b],
    [root, { ...a, repo: 'other' }, b],
    [root, { ...a, created: 15 }, b],
    [root, a, note('b', 10, 'a')],
  ]) {
    assert.equal(projectChat('cart', rows).quotes.size, 0)
    assert.equal(projectChat('cart', rows).answers.size, 0)
  }
})
test('public conversation is bounded and excludes unrelated posts and legacy notes', () => {
  const items = Array.from({ length: 62 }, (_, i) => note('a' + i, i + 2))
  const old = note('old', 66)
  if (old.reply?.type === 'note') old.reply.state = 'history'
  assert.deepEqual(projectChat('cart', [root, ...items, old]).mirrors, items.slice(2))
})

test('exchange navigation rejects stale opens, cycles and shadow messages', () => {
  const a = note('a', 10),
    b = note('b', 11, 'a'),
    c = note('c', 12, 'a'),
    d = note('d', 13, 'b')
  const chat = projectChat('cart', [root, a, c, b, d])
  assert.deepEqual(chat.exchanges.get(d), [a, b, c, d])
  const shadow = { ...a, reply: undefined }
  assert.equal(projectChat('cart', [root, a, shadow, b]).exchanges.size, 0)
  assert.equal(projectChat('cart', [root, { ...a, body: 'changed' }, b]).exchanges.size, 0)
  assert.equal(
    exchanges(
      new Map([
        [a, b],
        [b, a],
      ]),
    ).size,
    0,
  )
  assert.equal(previewExchange('closed', 'jump'), 'closed')
  assert.equal(previewExchange('reading', 'dismiss'), 'closed')
  assert.equal(previewExchange('reading', 'jump'), 'jumping')
  assert.equal(previewExchange('jumping', 'open'), 'reading')
})
