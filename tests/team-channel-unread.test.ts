import assert from 'node:assert/strict'
import test from 'node:test'
import { unreadByChannel, type Update } from '../src/team/feed.ts'

test('unread badges and menu entries agree after arrivals, reads and channel changes', () => {
  const channels = ['general', 'engineering', '@42', '__proto__']
  let seed = 1729
  const draw = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)
  const journal: Update[] = []
  const read = new Set<string>()
  for (let step = 0; step < 100; step++) {
    const id = 'post-' + step
    const channel = channels[(draw() >>> 8) % channels.length]
    journal.push({ id, channel, repo: 'local', body: id, author: 'Dev', created: step })
    // Repeated or unknown acknowledgements leave the visible lists intact.
    read.add('post-' + ((draw() >>> 8) % (step + 3)))
    const pending = journal.filter((row) => !read.has(row.id))
    const index = unreadByChannel(pending.toReversed())
    for (const name of channels) {
      const expected = pending.filter((row) => row.channel === name)
      assert.deepEqual(index.get(name) ?? [], expected.toReversed(), 'seed 1729 step ' + step)
    }
    assert.equal([...index.values()].flat().length, pending.length)
  }
})
