import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ReviewRenders, reviewedBuild } from '../server/production/reviewRenders.ts'

test('review handoffs require matching version, patch and round and no private state is serialized', async () => {
  const builds = new ReviewRenders()
  const stop = new AbortController()
  const open = (round: number, candidate: 0 | 1, patch: string) =>
    builds.forReview(round, [{ candidate, patch }], stop.signal, () => {}, false)
  builds.retain(1, 1, 'exact', new Map([['/index.html', Buffer.from('private')]]))
  assert.equal(open(1, 0, 'exact'), undefined)
  assert.equal(open(1, 1, 'changed'), undefined)
  assert.equal(open(2, 1, 'exact'), undefined)
  assert.equal(JSON.stringify(builds).includes('private'), false)
  const qa = open(1, 1, 'exact')!
  assert.match(qa.missing(1)!, /1440 and 320/)
  assert.match(qa.missing(0)!, /No matching/)
  const browser = qa.open()
  const response = await browser.call({ action: 'read', text: 'A desktop' })
  assert.doesNotMatch(JSON.stringify(response), /private/)
  assert.match(qa.missing(1)!, /1440 and 320/)
  browser.release()
  await assert.rejects(browser.call({ action: 'read', text: 'B desktop' }))
})

test('a repair ballot retains only the explicitly chosen unaffected preview in either blind order', () => {
  for (const label of ['A', 'B'] as const) {
    const other = label === 'A' ? 'B' : 'A'
    assert.equal(reviewedBuild({ decision: 'pass', vote: 'tie' }, label), true)
    assert.equal(reviewedBuild({ decision: 'blocked', vote: label }, label), false)
    for (const vote of ['A', 'B', 'tie'] as const) {
      assert.equal(
        reviewedBuild({ decision: 'continue', vote, repair: [other] }, label),
        vote === label,
      )
      assert.equal(reviewedBuild({ decision: 'continue', vote, repair: [label] }, label), false)
      assert.equal(
        reviewedBuild({ decision: 'continue', vote, repair: [label, other] }, label),
        false,
      )
      assert.equal(reviewedBuild({ decision: 'continue', vote }, label), false)
    }
  }
})
