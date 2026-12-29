import { goalGuides } from '../src/team/goalGuides.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { guidePromotion } from '../shared/rechecks.ts'
import type { Goal, GoalGuide } from '../shared/loops.ts'
import { promotionMenu, promotionOffer } from '../src/team/promotion.ts'

const text = 'Preserve the final cent'
const guide: GoalGuide = {
  job: 'job1',
  thread: 'goal',
  receipt: crypto.randomUUID(),
  index: 0,
  created: 12,
}
const fixture = {
  id: 'g',
  title: 'Gift cards',
  status: 'running',
  checks: ['Check cart'],
  feedback: [text],
  guides: [guide],
  repo: 'local',
  budget: 2,
  cycle: 1,
  steps: [
    { job: 'job1', role: 'Builder', cycle: 1, outcome: 'completed' },
    { job: 'job2', role: 'Reviewer', cycle: 1 },
  ],
} as Goal

test('only unique plain guidance can be promoted, in its own thread, while the current turn accepts checks', () => {
  assert.equal(promotionOffer(fixture, guide, text)?.request.job, 'job2')
  assert.equal(promotionOffer(fixture, guide, text)?.review, true)
  assert.equal(promotionOffer({ ...fixture, status: 'paused' }, guide, text), undefined)
  assert.equal(promotionOffer({ ...fixture, budget: 1 }, guide, text), undefined)
  assert.equal(guidePromotion(fixture, guide.receipt, 'source', text).phase, 'invalid')
  for (const patch of [
    { retry: true },
    { revision: true },
    { required: true },
    { blockerId: 'q' },
    { promotes: 'different' },
    { job: 'missing' },
  ] as const) {
    assert.equal(
      guidePromotion({ ...fixture, guides: [{ ...guide, ...patch }] }, guide.receipt, 'goal', text)
        .phase,
      'invalid',
    )
  }
  for (const duplicate of [
    { ...guide, index: 1 },
    { ...guide, receipt: crypto.randomUUID() },
  ]) {
    assert.equal(
      guidePromotion({ ...fixture, guides: [guide, duplicate] }, guide.receipt, 'goal', text).phase,
      'invalid',
    )
  }
  assert.equal(
    guidePromotion({ ...fixture, checks: [text] }, guide.receipt, 'goal', text).phase,
    'required',
  )
  const long = 'x'.repeat(501)
  assert.equal(
    guidePromotion({ ...fixture, feedback: [long] }, guide.receipt, 'goal', long).phase,
    'limited',
  )
})

test('confirmation rejects premature sends, repeated clicks, dismissal during save and stale acknowledgments', () => {
  assert.equal(promotionMenu('closed', 'send'), 'closed')
  assert.equal(promotionMenu('closed', 'open'), 'confirm')
  assert.equal(promotionMenu('confirm', 'close'), 'closed')
  assert.equal(promotionMenu('confirm', 'send'), 'sending')
  assert.equal(promotionMenu('sending', 'send'), 'sending')
  assert.equal(promotionMenu('sending', 'close'), 'sending')
  assert.equal(promotionMenu('sending', 'saved'), 'closed')
  assert.equal(promotionMenu('sending', 'failed'), 'failed')
  assert.equal(promotionMenu('failed', 'send'), 'failed')
  assert.equal(promotionMenu('failed', 'close'), 'closed')
  assert.equal(promotionMenu('confirm', 'saved'), 'confirm')
})

test('display combines only same-turn promotions and preserves distinct or ambiguous instructions', () => {
  const check: GoalGuide = {
    ...guide,
    receipt: crypto.randomUUID(),
    required: true,
    promotes: guide.receipt,
    index: 1,
  }
  function view(next: GoalGuide, feedback = [text, text]) {
    return goalGuides(
      { ...fixture, feedback, guides: [guide, next] },
      'root',
      undefined,
      new Set(),
      [],
    )
  }
  const combined = view(check)
  assert.equal(combined.length, 1)
  assert.equal(combined[0].guidance?.reference?.receipt, check.receipt)
  assert.match(combined[0].body, /From guidance/)
  const later = view({ ...check, job: 'job2' })
  assert.equal(later.length, 2)
  assert.equal(later[0].guidance?.text, text)
  assert.equal(later[1].guidance?.reference?.receipt, check.receipt)
  assert.equal(view(check, [text, 'Changed']).length, 2)
  assert.equal(view({ ...check, promotes: crypto.randomUUID() }).length, 2)
  assert.equal(view({ ...check, receipt: guide.receipt }).length, 2)
})
