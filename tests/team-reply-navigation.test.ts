import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyNavigation } from '../src/team/replyNavigation.ts'

const location = { channel: 'engineering', parent: 'root' }
const arrive = { type: 'arrive', repo: 'app', location } as const
const opening = replyNavigation(
  { phase: 'idle' },
  { ...arrive, type: 'open', source: 'reply', top: 85 },
)
const reading = replyNavigation(opening, arrive)
const back = {
  type: 'back',
  repo: 'app',
  location: { channel: 'engineering', focus: 'reply' },
} as const

test('reply returns to the originating row once', () => {
  assert.equal(opening.phase, 'opening')
  assert.equal(reading.phase, 'reading')
  const returning = replyNavigation(reading, back)
  assert.deepEqual(returning, { ...reading, phase: 'returning', location: back.location })
  assert.equal(replyNavigation(returning, { ...arrive, location: back.location }).phase, 'idle')
})

test('replacement visits, unread redirects and project switches cancel reply focus', () => {
  for (const event of [
    { ...arrive, repo: 'other' },
    { ...arrive, location: { ...location } },
    { ...arrive, location: { ...location, focus: 'new' } },
    back,
  ])
    assert.equal(replyNavigation(opening, event).phase, 'idle')
  assert.equal(
    replyNavigation(reading, { ...back, location: { ...back.location, focus: 'wrong' } }).phase,
    'idle',
  )
})
test('switching threads keeps the channel anchor only within the same project and channel', () => {
  const change = {
    type: 'open',
    repo: 'app',
    location: { channel: 'engineering', parent: 'other' },
    source: 'other',
    top: 123,
    overview: true,
  } as const
  for (const event of [
    change,
    { ...change, repo: 'elsewhere' },
    { ...change, location: { channel: 'general', parent: 'other' } },
  ]) {
    const next = replyNavigation(reading, event)
    assert.equal(next.phase, 'opening')
    assert.equal(next.top, event === change ? 85 : 123)
    assert.equal(next.source, 'other')
  }
})
