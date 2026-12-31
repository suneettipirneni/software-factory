import { ticketActions } from '../src/production/desk.ts'
import { goalStations } from '../src/floor/goalStations.ts'
import { deliveries } from '../src/goals/deliveryList.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reviewItems, matchesReview, searchReviews } from '../src/production/reviews.ts'
import type { ProductionState, Ticket, Trial } from '../shared/production/contracts.ts'
import { createLanding } from '../server/production/lander.ts'

const skills = {
  'design-principles': 'Clear ownership',
  'project-goals': 'Protect edits',
  'empirical-research': 'Repeated losses',
}
const base = 'a'.repeat(40)
const models = ['a', 'b', 'c', 'd']
const verify = 'node --test drafts.test.js'
function ticket(id: string, phase: Ticket['phase'], previous?: string): Ticket {
  return {
    id,
    phase,
    title: 'Fix draft ' + id,
    claim: 'Avoid lost work',
    sources: ['Inbox #45'],
    source: 'Inbox #45',
    principle: skills['design-principles'],
    goal: skills['project-goals'],
    verify,
    models,
    base,
    previous,
  }
}
function trial(phase: Trial['phase']): Trial {
  return {
    id: phase,
    phase,
    reason: 'Keep autosave rules',
    skill: 'project-goals',
    tasks: [{ task: 'Concurrent save', verify }],
    proposed: 'Check revision numbers',
    skills,
    models,
    base,
    results: [],
  }
}
function project(): ProductionState {
  return { revision: 1, tickets: [], trials: [], history: [], landing: createLanding(), skills }
}
test('review inbox counts only actionable builds and trials and follows correction chains', () => {
  assert.deepEqual(reviewItems(), [])
  const data = project()
  data.tickets = [
    ticket('old', 'returned'),
    ticket('repair', 'failed', 'old'),
    ticket('retry', 'choice', 'repair'),
    ticket('broken', 'failed'),
    ticket('conflict', 'returned'),
    ticket('question', 'decision'),
    ticket('new', 'backlog'),
    ticket('accepted', 'landed'),
    ticket('building', 'building'),
    ticket('rejected', 'rejected'),
    ticket('queued', 'queued'),
  ]
  data.trials = [
    trial('failed'),
    trial('won'),
    trial('adopted'),
    trial('discarded'),
    trial('running'),
  ]
  const items = reviewItems(data)
  assert.deepEqual(
    items.map((i) => i.id),
    ['retry', 'broken', 'conflict', 'question', 'failed', 'won'],
  )
  assert.deepEqual(
    items.filter((i) => matchesReview(i, 'Failed')).map((i) => i.id),
    ['broken', 'conflict', 'failed'],
  )
  assert.equal(items.filter((i) => matchesReview(i, 'Open threads')).length, 0)
  assert.equal(items.filter((i) => matchesReview(i, 'Decisions')).length, 6)
  assert.equal(searchReviews(items, ' inbox #45 ').length, 4)
  assert.equal(searchReviews(items, 'concurrent SAVE').length, 2)
  assert.equal(searchReviews(items, 'drafts.test.js').length, 6)
})
test('landing contributes one decision per queue and search covers candidates behind the active batch', () => {
  const data = project()
  const { landing } = data
  landing.queue = ['Fix restore', 'Save history'].map((title) => ({
    id: title,
    title,
    patch: 'patch',
    base,
    verify,
  }))
  assert.equal(reviewItems(data).length, 1)
  assert.equal(searchReviews(reviewItems(data), 'history')[0].action, 'Prepare batch')
  landing.phase = 'checking'
  landing.active = {
    id: 'batch',
    status: 'checking',
    candidateIds: ['Fix restore'],
    base,
    commit: 'b'.repeat(40),
    verify,
    checks: [],
  }
  assert.equal(reviewItems(data)[0].action, 'Add check results')
  landing.active = null
  landing.phase = 'cancelled'
  assert.equal(reviewItems(data)[0].action, 'Retry batch')
  landing.phase = 'ready'
  assert.equal(reviewItems(data)[0].action, 'Verify manual merge')
  landing.phase = 'landed'
  landing.queue = []
  assert.deepEqual(reviewItems(data), [])
})

test('floor badges and the goal list share the current comparison and omit superseded notices', () => {
  const data = project()
  data.tickets = [
    ticket('old', 'returned'),
    ticket('new', 'researching', 'old'),
    ticket('choice', 'choice'),
    ticket('done', 'landed'),
  ]
  data.trials = [trial('running')]
  const decisions = reviewItems(data)
  assert.deepEqual(
    goalStations(data, decisions).map((s) => [s.id, s.stage]),
    [
      ['choice', 'Review'],
      ['new', 'Planning'],
      ['running', 'Testing'],
    ],
  )
  const items = deliveries([], data.tickets)
  assert.deepEqual(
    items.map((i) => i.id),
    ['choice', 'new', 'old', 'done'],
  )
  data.tickets[1].phase = 'building'
  assert.equal(goalStations(data, decisions).find((s) => s.id === 'new')?.stage, 'Building')
})

import { comparisonThreads } from '../src/team/comparisonThreads.ts'

test('a comparison follows its exact reply, collapses corrections and skips stale source data', () => {
  const data = project()
  const root = {
    id: 'root',
    created: 1,
    author: 'You',
    body: 'Help',
    repo: 'here',
    channel: 'general',
  }
  const message = { id: 'reply', created: 2, author: 'You', body: 'Fix this' }
  const reply = { ...root, ...message, parent: root.id }
  const origins = [
    {
      kind: 'team' as const,
      thread: { root: root.id, selected: reply.id, channel: root.channel, messages: [message] },
    },
  ]
  data.tickets = [
    { ...ticket('old', 'returned'), origins },
    { ...ticket('q', 'decision', 'old'), error: 'Round up?', origins },
    { ...ticket('second', 'choice'), origins },
  ]
  const links = comparisonThreads([root, reply], root.repo, data, reviewItems(data))
  assert.equal(links.byRoot.get(root)?.length, 2)
  assert.equal(links.byMessage.get(reply)?.length, 2)
  assert.equal(links.byMessage.has(root), false)
  assert.equal(links.requests.length, 2)
  assert.ok(links.requests[0].question)
  assert.equal(links.requests[0].detail, 'Round up?')
  assert.equal(
    comparisonThreads([root, { ...reply, created: 3 }], root.repo, data, reviewItems(data)).requests
      .length,
    0,
  )
  data.tickets = [{ ...ticket('next', 'queued'), origins }]
  data.landing.queue = [{ id: 'next', title: 'Fix', patch: 'patch', base, verify }]
  assert.equal(
    comparisonThreads([root, reply], root.repo, data, reviewItems(data)).requests[0].decision.kind,
    'landing',
  )
})

test('a stalled team review keeps saved drafts with the lead, even with a stale inbox decision', () => {
  const data = project()
  const message = { id: 'root', created: 1, author: 'You', body: 'Fix this' }
  const post = { ...message, repo: 'here', channel: 'general' }
  const goal = ticket('team', 'failed')
  goal.error = 'Verification failed'
  goal.conversational = true
  goal.origins = [
    {
      kind: 'team',
      thread: { root: post.id, selected: post.id, channel: post.channel, messages: [message] },
    },
  ]
  const lead = { id: 'lead', name: 'Mei', role: 'Lead' as const, expertise: [] }
  goal.crew = { lead, builders: [], reviewers: [] }
  data.tickets = [goal]
  const stale = reviewItems(data)
  assert.equal(stale[0].action, 'Review failure')
  const copy = { patch: 'unsent patch', requiredCases: [], feedback: [] }
  goal.drafts = { mode: 'split', scope: 'test', base, copies: [undefined, copy] }
  const links = () => comparisonThreads([post], post.repo, JSON.parse(JSON.stringify(data)), stale)
  assert.deepEqual(reviewItems(data), [])
  assert.deepEqual(links().requests, [])
  const single = links().timeline.get(post)?.[0]
  assert.ok(single)
  assert.equal(single.decision, undefined)
  assert.equal(single.label, 'Review paused')
  assert.match(single.detail, /Mei.*One draft saved/)
  goal.drafts.copies[0] = copy
  const both = links().timeline.get(post)?.[0]
  assert.ok(both)
  assert.match(both.detail, /Mei.*Both drafts saved/)
  assert.doesNotMatch(both.detail, /unsent patch|Verification failed/)
  assert.deepEqual(ticketActions(goal), ['retry', 'reject'])

  const actionable: Partial<Ticket>[] = [
    { error: 'Blocked: grant access' },
    { pendingBrowser: { candidate: 0 as const } },
    { conversational: undefined },
    { crew: { builders: [], reviewers: [] } },
    { base: 'b'.repeat(40) },
    {
      drafts: {
        ...goal.drafts,
        copies: [undefined, { ...copy, patch: ' ' }],
      },
    },
  ]
  for (const change of actionable) {
    data.tickets = [{ ...goal, ...change }]
    assert.equal(reviewItems(data)[0]?.action, 'Review failure')
    assert.equal(links().requests.length, 1)
    assert.equal(links().timeline.get(post)?.[0].managerReview, undefined)
  }
  data.tickets = [{ ...goal, phase: 'decision', error: 'Which team?' }]
  assert.equal(reviewItems(data)[0]?.action, 'Answer Lead')
  data.tickets = [{ ...goal, phase: 'cancelled' }]
  assert.deepEqual(reviewItems(data), [])
  assert.deepEqual(ticketActions(data.tickets[0]), ['retry', 'reject'])
  assert.equal(
    comparisonThreads([post], post.repo, data, []).timeline.get(post)?.[0].managerReview,
    undefined,
  )
})
