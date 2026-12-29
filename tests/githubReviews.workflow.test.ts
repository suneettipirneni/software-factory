import assert from 'node:assert/strict'
import test from 'node:test'
import {
  readTransition,
  reviewTransition,
  type GitHubRead,
  type ReviewState,
} from '../src/workspace/githubWorkflow.ts'
import type { ReviewSnapshot } from '../shared/github.ts'

const repo = 'org/repo'
const query = { repo, pull: 1 }
const data: ReviewSnapshot = {
  repo,
  pull: 1,
  head: 'a'.repeat(40),
  total: 10,
  truncated: false,
  threads: Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    path: 'src/a.ts',
    line: i + 1,
    resolved: false,
    outdated: false,
    totalComments: 1,
    comments: i === 9 ? [] : [{ id: String(i), url: '', author: 'dev', body: 'review' }],
  })),
}

test('read reset rejects stale successes, failures, duplicate begins and late errors after retry', () => {
  const read = readTransition<string>
  const idle: GitHubRead<string> = { phase: 'idle', version: 0 }
  const loading = read(idle, { type: 'load', query })
  assert.equal(read(loading, { type: 'load', query }), loading)
  const reset = read(loading, { type: 'reset' })
  const another = read(reset, { type: 'load', query })
  assert.equal(
    read(another, { type: 'received', version: loading.version, data: 'stale' }),
    another,
  )
  assert.equal(read(another, { type: 'failed', version: loading.version, error: 'late' }), another)
  const failed = read(another, { type: 'failed', version: another.version, error: 'offline' })
  assert.equal(failed.phase, 'failed')
  const retry = read(failed, { type: 'load', query })
  const ready = read(retry, { type: 'received', version: retry.version, data: 'latest' })
  assert.equal(ready.phase, 'ready')
  assert.equal(ready.data, 'latest')
  assert.deepEqual(ready.query, query)
  assert.equal(read(ready, { type: 'failed', version: ready.version, error: 'late' }), ready)
  const refresh = read(ready, { type: 'load', query, keepPrevious: true })
  const unavailable = read(refresh, { type: 'failed', version: refresh.version, error: 'offline' })
  assert.equal(unavailable.phase, 'failed')
  assert.equal(unavailable.data, 'latest')
  const reload = read(ready, { type: 'load', query })
  assert.equal(reload.phase, 'loading')
  assert.equal(reload.data, undefined)
})

test('review selection is bounded and frozen during verification, only its own result can settle', () => {
  const idle: ReviewState = { phase: 'idle' }
  const load = reviewTransition(idle, { type: 'load' })
  const ready = reviewTransition(load, { type: 'loaded', request: load, data })
  for (const state of [idle, load, ready])
    assert.equal(reviewTransition(state, { type: 'verify' }), state)
  for (const id of ['9', 'missing'])
    assert.equal(reviewTransition(ready, { type: 'toggle', id }), ready)
  let selected: ReviewState = ready
  for (let i = 0; i < 9; i++)
    selected = reviewTransition(selected, { type: 'toggle', id: String(i) })
  assert.equal(selected.phase, 'ready')
  assert.equal(selected.ids.length, 8)
  const pending = reviewTransition(selected, { type: 'verify' })
  assert.equal(pending.phase, 'verifying')
  assert.equal(reviewTransition(pending, { type: 'toggle', id: '0' }), pending)
  assert.equal(reviewTransition(pending, { type: 'clear' }), pending)
  assert.equal(reviewTransition(pending, { type: 'load' }), pending)
  assert.equal(reviewTransition(pending, { type: 'verify' }), pending)
  assert.equal(reviewTransition(pending, { type: 'verified', request: load }), pending)
  const done = reviewTransition(pending, { type: 'verified', request: pending })
  assert.deepEqual(done, selected)
  const cleared = reviewTransition(done, { type: 'clear' })
  assert.deepEqual(cleared, ready)
})

test('review retry ignores superseded loads and drops selection on verification failure', () => {
  const load = reviewTransition({ phase: 'idle' }, { type: 'load' })
  const failed = reviewTransition(load, { type: 'failed', request: load, error: 'denied' })
  const retry = reviewTransition(failed, { type: 'load' })
  assert.equal(reviewTransition(retry, { type: 'loaded', request: load, data }), retry)
  assert.equal(reviewTransition(retry, { type: 'failed', request: load, error: 'late' }), retry)
  const ready = reviewTransition(retry, { type: 'loaded', request: retry, data })
  const selected = reviewTransition(ready, { type: 'toggle', id: '1' })
  const pending = reviewTransition(selected, { type: 'verify' })
  const stale = reviewTransition(pending, { type: 'failed', request: pending, error: 'changed' })
  assert.deepEqual(stale, { phase: 'failed', error: 'changed' })
  assert.equal(reviewTransition(stale, { type: 'verified', request: pending }), stale)
  const reload = reviewTransition(stale, { type: 'load' })
  assert.deepEqual(reviewTransition(reload, { type: 'loaded', request: reload, data }), ready)
})
