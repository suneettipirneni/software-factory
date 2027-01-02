import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ReviewRenders } from '../server/production/reviewRenders.ts'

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
