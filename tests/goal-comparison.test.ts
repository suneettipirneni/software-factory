import { fromTask, sourcePosts } from '../src/goals/origins.ts'
import type { TeamPost } from '../shared/contracts.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  comparisonClaim,
  comparisonReadiness,
  switchDelivery,
  comparisonReceipt,
  comparisonSource,
  initialDelivery,
} from '../src/goals/comparison.ts'

test('only fresh briefs default to comparison after project setup, except explicit audit requests', () => {
  assert.equal(initialDelivery({ ready: true, audit: false, seeded: false }), 'compare')
  assert.equal(initialDelivery({ ready: false, audit: false, seeded: false }), 'pipeline')
  assert.equal(initialDelivery({ ready: true, audit: false, seeded: true }), 'pipeline')
  assert.equal(initialDelivery({ ready: false, audit: true, seeded: true }), 'compare')
})
test('comparison keeps chosen excerpts and original source without silently clipping the claim', () => {
  const source = {
    root: 'start',
    selected: 'chosen',
    channel: 'dev',
    messages: [{ author: 'Me', body: 'x'.repeat(2001) + 'end', created: 1, id: 'chosen' }],
  }
  assert.equal(comparisonSource(source), 'Team chosen')
  assert.equal(comparisonSource(undefined, -7), 'Session SF-S7')
  const result = comparisonClaim('Fix blank views', 'Check 1\nCheck 2', source)
  assert.match(result, /Fix blank views\n\nSuccess criteria\nCheck 1\nCheck 2/)
  assert.ok(result.endsWith(source.messages[0].body))
})
test('resolve linked duplicates while ignoring stale tickets and unrelated sources', () => {
  const target = {
    goal: 'Always check',
    principle: 'Keep it simple',
    verify: 'node --test',
    source: 'Team x',
    models: ['a', 'b', 'c', 'd'],
  }
  const receipt = {
    ...target,
    id: 'open',
    claim: 'a b',
    sources: ['Team x'],
    phase: 'backlog' as const,
  }
  const tickets = [{ ...receipt, id: 'old', phase: 'landed' as const }, receipt]
  assert.equal(comparisonReceipt(tickets, ' a b ', target), 'open')
  assert.equal(comparisonReceipt(tickets, 'a b', { ...target, source: 'Team y' }), undefined)
  assert.equal(comparisonReceipt(tickets, 'Other', target), undefined)
  for (const change of [
    { verify: 'npm test' },
    { audit: true as const },
    { goal: 'Different goal' },
    { principle: 'Different principle' },
    { budget: { name: 'cold', maxMs: 5 } },
  ]) {
    assert.equal(comparisonReceipt(tickets, 'a b', { ...target, ...change }), undefined)
  }
})

test('switching back to the pipeline preserves edits only once comparison has been opened', () => {
  assert.equal(switchDelivery('pipeline', 'pipeline'), 'pipeline')
  assert.equal(switchDelivery('pipeline', 'compare'), 'compare')
  assert.equal(switchDelivery('compare', 'pipeline'), 'returned')
  assert.equal(switchDelivery('returned', 'compare'), 'compare')
})
test('comparison readiness requires exact excerpts, a standalone command and four distinct model IDs', () => {
  const skills = {
    'design-principles': 'Prefer clear code',
    'project-goals': 'Always test',
    'empirical-research': 'Run the test suite',
  }
  const ready = comparisonReadiness(skills, 'Always test', 'clear code', 'node --test', [
    'a',
    'b',
    'c',
    'd',
  ])
  assert.deepEqual(ready, { valid: true, context: true, assigned: true })
  const rejected = comparisonReadiness(skills, 'Inexact', 'clear code', 'node --test && true', [
    'a',
    'b',
    'c',
    'A',
  ])
  assert.deepEqual(rejected, { valid: false, context: false, assigned: false })
})

test('only intact Team posts and the original session job resolve saved source links', () => {
  const task = { repo: 'project', id: 7, job: 'the job' }
  const message = { id: 'source', author: 'You', body: 'A real example', created: 5 }
  const post = { ...message, channel: 'general', repo: task.repo } as TeamPost
  const ticket = {
    origins: [
      {
        kind: 'team' as const,
        thread: { selected: post.id, root: post.id, channel: post.channel, messages: [message] },
      },
      { kind: 'session' as const, job: task.job, session: task.id },
    ],
  }
  assert.deepEqual(sourcePosts(ticket, [post], task.repo), [post])
  assert.deepEqual(sourcePosts(ticket, [post, post], task.repo), [])
  assert.deepEqual(sourcePosts(ticket, [{ ...post, body: 'New message' }], task.repo), [])
  assert.deepEqual(sourcePosts(ticket, [post], 'other'), [])
  assert.ok(fromTask(ticket, task, task.repo))
  assert.ok(!fromTask(ticket, { ...task, job: 'a retry' }, task.repo))
  assert.ok(!fromTask(ticket, task, 'other'))
})

import { chatComparison, chatSettings, confirmedGoal, goalOffer } from '../src/team/goalRequest.ts'
import { confirmation, assertConfirmation } from '../shared/production/confirmation.ts'
import { comparisonModels, teamComparisonBrief, projectCheck } from '../src/goals/comparison.ts'
import { quoteReply } from '../src/team/threadAsk.ts'

const post = {
  id: 'post',
  repo: 'project',
  body: 'I see duplicate messages. Keep pins.',
  created: 7,
  channel: 'engineering',
  author: 'You',
}
const answer = {
  ...post,
  id: 'discussion-post-job',
  task: 42,
  author: 'Builder',
  parent: post.id,
  body: 'I found two entries.\n\nWant me to fix duplicate messages?',
  created: 8,
}
const accepted = {
  ...post,
  id: 'accepted',
  parent: post.id,
  body: 'Yes, please!',
  created: 9,
  quoted: quoteReply(answer),
}
const verified = new Map([[answer, post]])
test('only explicit confirmation of the last verified proposal can start work', () => {
  for (const text of [
    'yes',
    'Yes, go ahead.',
    'Sure!',
    'Please do',
    'let’s do it',
    'go for it',
    'Let’s build that!',
    'Go ahead and implement it',
    'Start the goal',
  ])
    assert.equal(confirmation(text), 'accept', text)
  for (const text of [
    'yes, but wait',
    'yes?',
    'yes if it passes',
    'build it and deploy',
    'start this goal if it works',
    'I want this',
    '> yes',
    '@Lead yes',
  ])
    assert.equal(confirmation(text), undefined, text)
  assert.equal(confirmation('Not now'), 'decline')
  assert.equal(goalOffer([post, answer], new Map()), undefined)
  assert.equal(goalOffer([post, answer, accepted], verified), undefined)
  assert.equal(goalOffer([post, answer], verified, 'elsewhere'), undefined)
  const brief = confirmedGoal(goalOffer([post, answer], verified)!, accepted)
  assertConfirmation(brief.source, [post, answer, accepted], post.repo)
  assert.throws(() =>
    assertConfirmation(brief.source, [post, answer, { ...accepted, body: 'no' }], post.repo),
  )
  assert.throws(() =>
    assertConfirmation(
      brief.source,
      [post, answer, accepted, { ...accepted, id: 'next' }],
      post.repo,
    ),
  )
})
test('a chat request uses the current operator decisions, four available models and the actual source', () => {
  const skills = {
    'project-goals': 'Keep the inbox accurate.',
    'design-principles': 'Keep history.',
    'empirical-research': 'Run verified tests.\nnode --test\nnode --test',
  }
  const settings = chatSettings(skills)!
  assert.equal(settings.verify, 'node --test')
  for (const text of ['node --test && true', 'node --test\npnpm test', 'Run node --test'])
    assert.equal(projectCheck({ ...skills, 'empirical-research': text }), undefined)
  const models = comparisonModels(
    ['A', 'a', 'B', 'C', 'no', 'D'].map((id) => ({ id, efforts: id === 'no' ? ['low'] : [] })),
  )
  assert.deepEqual(models, ['A', 'B', 'C', 'D'])
  const action = chatComparison(
    confirmedGoal(goalOffer([post, answer], verified)!, accepted),
    settings,
    models,
  )!
  assert.equal(action.start, 'compare')
  assert.equal(action.title, 'Fix duplicate messages')
  assert.deepEqual(sourcePosts({ origins: [action.origin] }, [post, answer, accepted], post.repo), [
    accepted,
  ])
  assert.equal(
    teamComparisonBrief({
      ...action.origin.thread,
      messages: [{ ...action.origin.thread.messages[0], author: 'Lead' }],
    }),
    undefined,
  )
})

function sparseAnswer(channel: string) {
  const first: TeamPost = {
    ...post,
    channel,
    body: 'Build a directory with search and CSV export.',
  }
  const question: TeamPost = {
    ...answer,
    channel,
    body: 'Should it include customers or just staff?',
  }
  const parent = channel.startsWith('@') ? undefined : first.id
  const reply: TeamPost = {
    ...post,
    channel,
    id: 'staff',
    parent,
    body: 'Just staff, please.',
    created: 9,
    ...(parent ? { contextIds: [first.id, question.id], quoted: quoteReply(question) } : {}),
  }
  const offer: TeamPost = {
    ...answer,
    channel,
    id: 'discussion-staff-result',
    task: 45,
    parent: parent ?? reply.id,
    created: 10,
    body: 'Want me to create the staff directory?',
  }
  const yes: TeamPost = {
    ...accepted,
    channel,
    parent: offer.parent,
    quoted: quoteReply(offer),
    created: 11,
  }
  const links = new Map([
    [question, first],
    [offer, reply],
  ])
  const rows = [first, question, reply, offer]
  const settings = chatSettings({
    'project-goals': 'Search quickly',
    'design-principles': 'Stay accessible',
    'empirical-research': 'node --test',
  })!
  function intake(posts: TeamPost[] = rows, verified = links) {
    return chatComparison(confirmedGoal(goalOffer(posts, verified)!, yes), settings, [
      'one',
      'two',
      'three',
      'four',
    ])
  }
  return { first, question, reply, offer, yes, rows, links, intake }
}

for (const channel of ['general', '@builder']) {
  test(
    channel + ' retains the original brief through a sparse answer and rejects changed context',
    () => {
      const { first, question, reply, offer, yes, rows, intake } = sparseAnswer(channel)
      const { origin, claim } = intake()
      assert.match(claim, /search and CSV export/)
      assert.match(claim, /Just staff, please/)
      assert.equal(origin.thread.messages.length, channel === 'general' ? 5 : 3)
      assert.equal(origin.thread.selected, yes.id)
      const check = (posts: TeamPost[], text = claim) =>
        assertConfirmation(origin.thread, posts, first.repo, text)
      check([...rows, yes])
      assert.throws(() => check([{ ...first, body: 'Unrelated' }, question, reply, offer, yes]))
      assert.throws(() => check([...rows, yes], claim.replace('CSV', 'PDF')))
      assert.throws(() =>
        check([first, question, { ...reply, id: 'another', body: 'Interrupt' }, reply, offer, yes]),
      )
      assert.doesNotMatch(intake(rows, new Map([[offer, reply]])).claim, /CSV/)
      const unrelated = { ...first, id: 'different', parent: reply.parent, body: 'Unrelated' }
      assert.doesNotMatch(intake([first, question, unrelated, reply, offer]).claim, /CSV|Unrelated/)
    },
  )
}

test('thread history honors curated context and never traverses a prior proposal', () => {
  const { first, question, reply, offer, intake } = sparseAnswer('general')
  for (const change of [{ contextIds: [question.id] }, { quoted: quoteReply(first) }]) {
    const narrow = { ...reply, ...change }
    assert.doesNotMatch(
      intake(
        [first, question, narrow, offer],
        new Map([
          [question, first],
          [offer, narrow],
        ]),
      ).claim,
      /CSV/,
    )
  }
  const proposal = { ...question, body: 'Want me to export the directory?' }
  assert.doesNotMatch(
    intake(
      [first, proposal, reply, offer],
      new Map([
        [proposal, first],
        [offer, reply],
      ]),
    ).claim,
    /CSV/,
  )
})

test('multiple DM questions keep the full chain within the claim budget and reject ambiguous history', () => {
  const { first, question, reply, offer, yes, intake } = sparseAnswer('@builder')
  const original = { ...first, id: 'first', body: 'Make an accessible intranet app.', created: 4 }
  const extra = {
    ...question,
    id: 'discussion-first-next',
    parent: 'first',
    body: 'What feature comes first?',
    created: 5,
    task: 71,
  }
  const rows = [original, extra, first, question, reply, offer]
  const verified = new Map<TeamPost, TeamPost>([
    [extra, original],
    [question, first],
    [offer, reply],
  ])
  const { origin, claim } = intake(rows, verified)
  assert.match(claim, /accessible intranet app.*What feature.*CSV export.*Just staff/s)
  assertConfirmation(origin.thread, [...rows, yes], first.repo, claim)
  assert.throws(() =>
    assertConfirmation(
      origin.thread,
      [...rows, yes, { ...extra, channel: '@other' }],
      first.repo,
      claim,
    ),
  )
  const large = { ...original, body: 'x'.repeat(3000) }
  verified.set(extra, large)
  const shorter = intake([large, ...rows.slice(1)], verified)
  assert.match(shorter.claim, /CSV export/)
  assert.doesNotMatch(shorter.claim, /What feature/)
  assertConfirmation(
    shorter.origin.thread,
    [large, ...rows.slice(1), yes],
    first.repo,
    shorter.claim,
  )
})

for (const channel of ['general', '@builder']) {
  test(
    channel + ' links the operator’s original issue through a verified sparse clarification',
    () => {
      const { first, question, reply, offer, yes, intake } = sparseAnswer(channel)
      const request = { ...first, body: 'Implement iss-1 and keep the CSV export.' }
      const clarification = { ...question, body: 'Should it match ISS-9 or just include staff?' }
      const response = reply.quoted ? { ...reply, quoted: quoteReply(clarification) } : reply
      const rows = [request, clarification, response, offer]
      const links = new Map<TeamPost, TeamPost>([
        [clarification, request],
        [offer, response],
      ])
      const { origin, claim } = intake(rows, links)
      assert.equal(origin.thread.messages.length, channel === 'general' ? 5 : 3)
      assert.match(claim, /iss-1/)
      assert.deepEqual(assertConfirmation(origin.thread, [...rows, yes], first.repo, claim), [
        'ISS-1',
      ])
      assert.throws(() =>
        assertConfirmation(
          origin.thread,
          [...rows, yes],
          first.repo,
          claim.replace('iss-1', 'ISS-2'),
        ),
      )
    },
  )
}
