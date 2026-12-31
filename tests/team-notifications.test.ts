import assert from 'node:assert/strict'
import test from 'node:test'
import { comparisonThreads, type ComparisonRequest } from '../src/team/comparisonThreads.ts'
import { discussionLinks } from '../src/team/discussionQuotes.ts'
import { type Update } from '../src/team/feed.ts'
import { quoteReply } from '../src/team/threadAsk.ts'
import { threadKey } from '../src/team/following.ts'
import { questionKey, signals } from '../src/notifications/signals.ts'
import {
  allowed,
  combine,
  defaults,
  foreground,
  start,
  thread,
  transition,
} from '../src/notifications/delivery.ts'

const repo = 'factory'
const post = (id: string, changes: Partial<Update> = {}): Update => ({
  id,
  author: 'Mira',
  created: 101,
  repo,
  channel: 'general',
  body: 'Private text',
  ...changes,
})
const dm = post('direct', { channel: '@mira', parent: 'message' })
const reply = post('reply', { parent: 'source' })
function feed(updates: Update[]): Parameters<typeof signals>[0] {
  return {
    repo,
    rows: [...updates],
    updates,
    unread: updates,
    following: new Map(),
    actions: [],
    relays: discussionLinks(repo, updates, []),
    comparisons: comparisonThreads([], repo, undefined, []),
  }
}
function request(id: string): ComparisonRequest {
  const title = 'Refund change'
  const detail = 'Private text'
  return {
    post: reply,
    kind: 'comparison',
    id,
    title,
    detail,
    failed: false,
    question: false,
    label: 'Check change',
    decision: { kind: 'ticket', id, title, detail, failed: false, keywords: '', action: 'Review' },
  }
}
type State = ReturnType<typeof start>
function observe(state: State, items: ReturnType<typeof signals>, quiet = false) {
  return transition(state, { type: 'observe', now: 500, options: defaults, signals: items, quiet })
}
const initial = observe(start([]), new Map())

test('project, echo, author, read state and follow determine which replies interrupt', () => {
  const echo = post('duplicate')
  const data = feed([
    dm,
    reply,
    echo,
    post('a', { repo: 'other' }),
    post('b', { author: 'You' }),
    post('c', { author: 'Factory' }),
  ])
  data.relays.echoes.add(echo)
  const [direct, answer, ...others] = signals(data).values()
  assert.deepEqual(others, [])
  assert.equal(direct.kind, 'direct')
  assert.equal(answer.kind, 'reply')
  assert.equal(allowed(answer, defaults, 500), false)
  assert.equal(allowed(answer, { ...defaults, level: 'all' }, 500), true)
  const key = threadKey(reply.channel, 'source')
  data.following.set(key, { root: post('source'), unread: [reply], state: 'unread' })
  const followed = signals(data).get(answer.key)!
  assert.equal(allowed(followed, defaults, 500), true)
  assert.equal(thread(followed), key)
  assert.equal(allowed(followed, { ...defaults, muted: [key] }, 500), false)
  assert.equal(allowed(followed, { ...defaults, level: 'off' }, 500), false)
  const pause = { ...defaults, pausedUntil: 501 }
  assert.equal(allowed(followed, pause, 500), false)
  assert.equal(allowed(followed, pause, 501), true)
  data.unread = []
  assert.equal(allowed(signals(data).get(answer.key)!, defaults, 500), false)
})

test('the initial snapshot, an open inbox, and already visible responses stay silent', () => {
  const items = signals(feed([dm]))
  const warm = observe(start([]), items)
  assert.equal(warm.history.length, 1)
  assert.deepEqual(warm.waiting, [])
  const quiet = observe(initial, items, true)
  assert.deepEqual(observe(quiet, items).waiting, [])
  const state = observe(initial, items)
  const drained = transition(state, {
    type: 'show',
    keys: state.waiting,
    reading: new Set(state.waiting),
    signals: items,
  })
  assert.deepEqual(drained.visible, [])
  assert.equal(observe(drained, items), drained)
  assert.deepEqual(observe(start(state.history), items).waiting, [])
  assert.equal(JSON.stringify(state.history).includes(dm.body), false)
})

test('a blocker leads a burst, shared source decisions stay distinct and stale callbacks are ignored', () => {
  const data = feed([dm])
  const problem = post('failure')
  data.actions.push({ kind: 'Failure', priority: 'High', post: problem, reason: 'Failed' })
  data.comparisons.requests.push(request('one'), request('two'), {
    ...request('three'),
    question: true,
  })
  const items = signals(data)
  const pending = observe(initial, items)
  assert.equal(pending.waiting.length, 5)
  const show = {
    type: 'show' as const,
    keys: pending.waiting,
    reading: new Set<string>(),
    signals: items,
  }
  const toast = transition(pending, show)
  assert.deepEqual(
    toast.visible.map((k) => items.get(k)?.kind),
    ['blocked', 'question', 'review', 'review', 'direct'],
  )
  assert.equal(transition(toast, show), toast)
  assert.equal(transition(toast, { type: 'dismiss', key: toast.visible[1] }), toast)
  const resolved = observe(pending, signals(feed([dm])))
  assert.equal(transition(resolved, show), resolved)
  const dismissed = transition(toast, { type: 'dismiss', key: toast.visible[0] })
  assert.deepEqual(observe(dismissed, items).visible, [])
  assert.equal(JSON.stringify(dismissed.history).includes('Private text'), false)
})

test('a new question on an existing thread has an independent receipt', () => {
  const question = post('q', { parent: 'source', body: 'Which region should I use?' })
  const data = feed([question])
  data.relays.finalReplies.set(question, post('source', { author: 'You' }))
  const state = observe(initial, signals(data))
  assert.equal(state.history[0].kind, 'question')
  assert.equal(state.waiting.length, 1)
  data.comparisons.requests.push({ ...request('one'), question: true })
  const next = observe(state, signals(data))
  assert.equal(next.waiting.length, 2)
  assert.equal(next.waiting[1], questionKey(reply, 'one', 'Private text'))
  data.comparisons.requests[0].detail = 'Which environment?'
  const revised = observe(next, signals(data))
  assert.equal(revised.history.length, 3)
  assert.equal(revised.waiting.length, 2)
  assert.ok(!revised.waiting.includes(next.waiting[1]))
})

test('later storage events merge without replay or unbounded history', () => {
  const batch = signals(
    feed(Array.from({ length: 180 }, (_, i) => post('d' + i, { channel: '@mira', created: i }))),
  )
  const first = observe(start([]), batch)
  assert.equal(first.history.length, 150)
  assert.equal(first.history[0].created, 179)
  assert.deepEqual(observe(first, batch).waiting, [])
  const sync = transition(initial, { type: 'sync', history: first.history })
  assert.deepEqual(combine(sync.history, first.history), first.history)
  const latest = signals(feed([post('d179', { channel: '@mira', created: 179 })]))
  assert.deepEqual(observe(sync, latest).waiting, [])
})

test('a fast confirmation retires the quoted offer without hiding the next question', () => {
  const offer = post('offer', { parent: 'source', body: 'Want me to fix it?' })
  const data = feed([offer])
  data.relays.finalReplies.set(offer, post('source', { author: 'You' }))
  const pending = observe(initial, signals(data))
  const showing = transition(pending, {
    type: 'show',
    keys: pending.waiting,
    reading: new Set(),
    signals: signals(data),
  })
  assert.equal(showing.visible.length, 1)
  const answer = post('confirmation', {
    author: 'You',
    parent: 'source',
    body: 'Yes',
    created: 105,
    quoted: quoteReply(offer),
  })
  data.rows.push({ ...answer, channel: 'other' })
  assert.equal(observe(showing, signals(data)), showing)
  data.rows.push(answer)
  data.comparisons.requests.push({ ...request('next'), post: offer, question: true })
  const items = signals(data)
  for (const last of [showing, pending]) {
    const next = observe(last, items)
    assert.deepEqual(next.visible, [])
    assert.equal(next.waiting.length, 1)
    assert.equal(items.get(next.waiting[0])?.request?.id, 'next')
  }
})

test('a priority arrival waits for the current interaction and stale events cannot retarget it', () => {
  const first = signals(feed([dm]))
  const pending = observe(initial, first)
  const direct = transition(pending, {
    type: 'show',
    keys: pending.waiting,
    reading: new Set(),
    signals: first,
  })
  const key = foreground(direct)
  const held = transition(direct, { type: 'hold', key })
  const data = feed([dm])
  data.comparisons.requests.push({ ...request('urgent'), failed: true })
  const items = signals(data)
  const next = observe(held, items)
  const waiting = transition(next, {
    type: 'show',
    keys: next.waiting,
    reading: new Set(),
    signals: items,
  })
  assert.equal(foreground(waiting), key)
  assert.equal(waiting.visible.length, 2)
  const urgent = waiting.visible[0]
  assert.equal(items.get(urgent)?.kind, 'blocked')
  assert.equal(foreground(transition(waiting, { type: 'release', key })), urgent)
  const dismissed = transition(waiting, { type: 'dismiss', key })
  assert.deepEqual(dismissed.visible, [urgent])
  for (const type of ['dismiss', 'release', 'hold'] as const)
    assert.equal(transition(dismissed, { type, key }), dismissed)
  data.unread = []
  assert.equal(foreground(observe(waiting, signals(data))), urgent)
  assert.equal(observe(waiting, items, true).held, undefined)
})
