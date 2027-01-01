// node tests/benchmarks/team-unread.mjs
// Isolate sidebar count derivation from Chromium layout and input scheduling.
import assert from 'node:assert/strict'
import { unreadByChannel } from '../../src/team/feed.ts'

const channels = Array.from({ length: 20 }, (_, i) => 'channel-' + i)
const unread = Array.from({ length: 10000 }, (_, i) => ({
  channel: channels[i % channels.length],
  id: 'post-' + i,
}))
const before = () => channels.map((name) => unread.filter((p) => p.channel === name).length)
const after = () => {
  const index = unreadByChannel(unread)
  return channels.map((name) => index.get(name)?.length ?? 0)
}
assert.deepEqual(after(), before())
const variants = { before, after }
const samples = { before: [], after: [] }
for (let run = 0; run <= 10; run++) {
  // Alternate order, include the cost of rebuilding the entire index.
  for (const name of run % 2 ? ['before', 'after'] : ['after', 'before']) {
    const count = variants[name]
    let total = 0
    const start = performance.now()
    for (let i = 0; i < 25; i++) total += count()[i % channels.length]
    const ms = (performance.now() - start) / 25
    assert.equal(total, 12500)
    if (run) samples[name].push(ms)
  }
}
console.log(JSON.stringify(samples))
