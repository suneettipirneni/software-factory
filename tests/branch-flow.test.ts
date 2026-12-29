import test from 'node:test'
import assert from 'node:assert/strict'
import {
  branchFlow,
  initialBranch,
  reviewTopic,
  checkSnapshot,
  type BranchState,
} from '../src/workspace/branchFlow.ts'
import type { BranchComparison, BranchRefs } from '../shared/branchReview.ts'
import type { BranchTopic } from '../shared/branchTopic.ts'

const main = 'refs/heads/main'
const other = 'refs/remotes/origin/trunk'
const pin = {
  branch: 'refs/heads/feature',
  head: 'a'.repeat(40),
  base: main,
  tip: 'b'.repeat(40),
  ancestor: 'c'.repeat(40),
}
const refs: BranchRefs = {
  branch: pin.branch,
  head: pin.head,
  omitted: 0,
  refs: [
    { ref: other, oid: pin.tip },
    { ref: main, oid: pin.tip },
  ],
}
const data: BranchComparison = {
  ...pin,
  ahead: 1,
  behind: 2,
  commits: [],
  omitted: 0,
  files: ['a.ts', 'b.ts'].map((path) => ({
    id: path,
    path,
    additions: 1,
    deletions: 0,
    binary: false,
  })),
}
const topic: BranchTopic = { ...pin, paths: ['b.ts'] }
function load(state: BranchState, rows = refs) {
  assert.equal(state.phase, 'loading')
  return branchFlow(state, { type: 'loaded', request: state, refs: rows })
}
function resolve(state: BranchState, result = data) {
  assert.equal(state.phase, 'comparing')
  return branchFlow(state, { type: 'compared', request: state, data: result })
}
test('base switches reject stale successes and failures, including same commit ref aliases', () => {
  const start = load(initialBranch())
  assert.equal(start.phase, 'comparing')
  const second = branchFlow(start, { type: 'base', ref: other })
  assert.equal(second.phase, 'comparing')
  assert.equal(branchFlow(second, { type: 'failed', request: start, message: 'old' }), second)
  assert.equal(branchFlow(second, { type: 'compared', request: start, data }), second)
  assert.equal(resolve(second).phase, 'failed')
  assert.equal(resolve(second, { ...data, base: other }).phase, 'ready')
  const again = branchFlow(second, { type: 'base', ref: main })
  assert.equal(branchFlow(again, { type: 'compared', request: start, data }), again)
  assert.equal(resolve(again).phase, 'ready')
})
test('targeted review never widens silently on refresh, missing paths, or moved refs', () => {
  const ready = resolve(load(initialBranch(topic)))
  assert.equal(ready.phase, 'ready')
  assert.deepEqual(ready.selected, ['b.ts'])
  assert.equal(branchFlow(ready, { type: 'select', ids: ['missing'] }), ready)
  const picked = branchFlow(ready, { type: 'select', ids: ['a.ts'] })
  const refresh = branchFlow(picked, { type: 'refresh' })
  const same = resolve(load(refresh))
  assert.equal(same.phase, 'ready')
  assert.deepEqual(same.selected, ['a.ts'])
  assert.equal(resolve(load(refresh), { ...data, files: data.files.slice(1) }).phase, 'stale')
  assert.equal(resolve(load(refresh), { ...data, ancestor: 'e'.repeat(40) }).phase, 'stale')
  for (const changed of [
    { branch: 'HEAD' },
    { head: 'e'.repeat(40) },
    { refs: [] },
    { refs: [{ ref: main, oid: 'e'.repeat(40) }] },
  ]) {
    const stale = load(refresh, { ...refs, ...changed })
    assert.equal(stale.phase, 'stale')
    const retry = branchFlow(stale, { type: 'refresh' })
    assert.equal(load(retry, { ...refs, ...changed }).phase, 'stale')
    const latest = resolve(load(branchFlow(stale, { type: 'latest' })))
    assert.equal(latest.phase, 'ready')
    assert.deepEqual(latest.selected, [])
  }
})
test('unknown defaults require an explicit base and failed comparison retains the pin', () => {
  const choose = load(initialBranch(), { ...refs, refs: refs.refs.slice(0, 1) })
  assert.equal(choose.phase, 'choose')
  assert.equal(branchFlow(choose, { type: 'base', ref: main }), choose)
  const pending = load(initialBranch(topic))
  assert.equal(pending.phase, 'comparing')
  const failed = branchFlow(pending, { type: 'failed', request: pending, message: 'interrupted' })
  for (const state of [pending, failed]) {
    assert.equal(branchFlow(state, { type: 'base', ref: main }), state)
    const retry = resolve(load(branchFlow(state, { type: 'refresh' })))
    assert.equal(retry.phase, 'ready')
    assert.deepEqual(retry.selected, ['b.ts'])
  }
  assert.equal(load(branchFlow(failed, { type: 'refresh' }), { ...refs, refs: [] }).phase, 'stale')
})
test('handoff revalidates every Git identity and each path', () => {
  assert.deepEqual(reviewTopic(data, ['b.ts']), topic)
  assert.equal(reviewTopic(data, ['missing']), undefined)
  assert.equal(reviewTopic(data, ['b.ts', 'b.ts']), undefined)
  checkSnapshot(topic, data)
  for (const changed of [
    { branch: 'HEAD' },
    { base: other },
    { head: pin.tip },
    { tip: pin.head },
    { ancestor: pin.tip },
    { files: [] },
  ])
    assert.throws(() => checkSnapshot(topic, { ...data, ...changed }), /comparison changed/)
})
