import test from 'node:test'
import assert from 'node:assert/strict'
import {
  areaBetween,
  localLink,
  linkInPrompt,
  browserTransition,
  browserContext,
  samePage,
  type ChatBrowser,
} from '../src/workspace/chatBrowser.ts'
const page = {
  id: crypto.randomUUID(),
  controlId: crypto.randomUUID(),
  width: 1280,
  revision: crypto.randomUUID(),
  height: 800,
  url: 'http://localhost:3000/account?private=1',
  controlled: false,
}
const area = areaBetween({ x: 45, y: 80 }, { x: 5, y: 23 })
const owner = 'session-1'
const attach = { type: 'attach' as const, owner, page, comment: { area, text: 'Move this action' } }
const empty: ChatBrowser = { phase: 'empty' }
test('chat browser only binds to the displayed page and current control period', () => {
  assert.deepEqual(area, { x: 5, y: 23, width: 40, height: 57 })
  const state = browserTransition(empty, attach)
  assert.equal(state.phase, 'attached')
  assert.match(
    browserContext(state.attachment),
    /Comment 1 at \(5, 23\) · area 40 × 57 — Move this action/,
  )
  assert.doesNotMatch(browserContext(state.attachment), /private/)
  for (const patch of [
    { url: page.url + '#other' },
    { id: crypto.randomUUID() },
    { controlId: crypto.randomUUID() },
    { controlled: true },
    { width: 390 },
    { revision: crypto.randomUUID() },
    { height: 420 },
  ]) {
    const other = { ...page, ...patch }
    assert.equal(samePage(state.attachment, other), false)
    assert.equal(browserTransition(state, { ...attach, page: other }), state)
  }
  assert.equal(browserTransition(empty, { ...attach, page: { ...page, controlled: true } }), empty)
  assert.equal(browserTransition(state, { type: 'remove', index: 0, owner: 'other' }), state)
  assert.deepEqual(browserTransition(state, { type: 'detach' }), empty)
})
test('annotations are bounded and never combined across turns', () => {
  let state: ChatBrowser = empty
  for (let i = 0; i < 10; i++) state = browserTransition(state, attach)
  assert.equal(state.phase, 'attached')
  assert.equal(state.attachment.comments.length, 8)
  const removed = browserTransition(state, { type: 'remove', index: 1, owner })
  assert.equal(removed.phase, 'attached')
  assert.equal(removed.attachment.comments.length, 7)
  const next = browserTransition(removed, { ...attach, owner: 'session-2' })
  assert.equal(next.phase, 'attached')
  assert.equal(next.attachment.comments.length, 1)
})

test('chat links offer explicit attachment only for a local development page', () => {
  assert.equal(linkInPrompt('@Browser http://localhost:3000/cart.'), 'http://localhost:3000/cart')
  for (const url of [
    'https://localhost:3000',
    'file:///etc',
    'http://localhost:80',
    'http://localhost.example.org:3000',
    'http://user@localhost:3000',
    'http://localhost:3000@example.org:3000',
  ])
    assert.equal(localLink(url), undefined)
})

test('a changed page requires explicit replacement of every target, preserving unsent text', () => {
  const original = browserTransition(browserTransition(empty, attach), {
    ...attach,
    comment: { area, text: 'Second' },
  })
  assert.equal(original.phase, 'attached')
  const moved = { ...page, revision: crypto.randomUUID() }
  const observation = {
    type: 'observe' as const,
    owner,
    page: moved,
    attachment: original.attachment,
  }
  assert.equal(browserTransition(original, { ...observation, page }), original)
  assert.equal(browserTransition(original, { ...observation, owner: 'foreign' }), original)
  const stale = browserTransition(original, observation)
  assert.equal(stale.phase, 'stale')
  assert.equal(browserTransition(stale, attach), stale)
  assert.equal(browserTransition(stale, { ...observation, page }), stale)
  const replace = { ...observation, type: 'replace' as const }
  assert.equal(browserTransition(stale, replace), stale)
  const first = { ...replace, comment: { area: { ...area, x: 12 }, text: 'Updated' } }
  assert.equal(browserTransition(stale, { ...first, page: { ...moved, controlled: true } }), stale)
  const half = browserTransition(stale, first)
  assert.equal(half.phase, 'placing')
  assert.equal(half.placed, 1)
  assert.equal(half.attachment.comments[1].text, 'Second')
  assert.equal(browserTransition(half, first), half)
  assert.equal(browserTransition(half, observation), half)
  const second = {
    ...first,
    attachment: half.attachment,
    comment: { area: { ...area, x: 90 }, text: 'Second' },
  }
  assert.equal(browserTransition(half, { ...second, page }), half)
  assert.equal(
    browserTransition(half, { ...observation, attachment: half.attachment, page: null }).phase,
    'stale',
  )
  const done = browserTransition(half, second)
  assert.equal(done.phase, 'attached')
  assert.ok(samePage(done.attachment, moved))
  assert.deepEqual(done.attachment.comments, [first.comment, second.comment])
  assert.equal(browserTransition(done, second), done)
  assert.deepEqual(browserTransition(half, { type: 'detach' }), empty)
})
test('a page without comments still needs a new grant after control changes', () => {
  const initial = browserTransition(empty, { ...attach, comment: undefined })
  assert.equal(initial.phase, 'attached')
  const changed = {
    owner,
    attachment: initial.attachment,
    page: { ...page, controlId: crypto.randomUUID() },
  }
  const stale = browserTransition(initial, { ...changed, type: 'observe' })
  assert.equal(stale.phase, 'stale')
  const ready = browserTransition(stale, { ...changed, type: 'replace' })
  assert.equal(ready.phase, 'attached')
  assert.ok(samePage(ready.attachment, changed.page))
})
