import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStore } from '../server/storage.ts'
import { noticeReporter } from '../server/codex/friction.ts'
import { buildFeed } from '../src/team/feed.ts'

const origin = { repo: 'local/a', reporter: 'Quinn', source: 37 }
const payload = {
  summary: 'Incorrect checkout total',
  priority: 'Normal',
  evidence: 'Expected zero, got -10',
  suggestion: 'Clamp at zero',
}
test('agent reports survive restart and stale operator saves with attribution', (t) => {
  const path = mkdtempSync(join(tmpdir(), 'factory-notice-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  const db = join(path, 'journal.sqlite')
  let store = openStore(path, db)
  const file = noticeReporter(origin, 'a', store.fileNotice)
  assert.equal(file({ ...payload, repo: 'local/b' }).success, false)
  assert.equal(file({ ...payload, evidence: '' }).success, false)
  assert.equal(file(payload).success, true)
  assert.match(file({ ...payload, summary: 'incorrect  checkout total' }).text, /Already filed/)
  store.save({ key: 'friction', value: [] })
  store.close()
  store = openStore(path, db)
  t.after(() => store.close())
  const [row] = store.notices(0)
  assert.deepEqual(row.body, { ...origin, ...payload, job: 'a', created: row.body.created })
  assert.deepEqual(store.notices(row.id), [])
  const item = {
    id: 'agent-' + row.id,
    notice: row.body,
    body: payload.summary,
    done: false,
    ...origin,
  }
  const feed = buildFeed('local/a', [], [], [], [item])
  assert.equal(feed[0].channel, 'friction')
  assert.equal(feed[0].author, 'Quinn')
  assert.deepEqual(buildFeed('local/b', [], [], [], [item]), [])
})
test('failed notice writes can retry, and the turn budget counts only distinct reports', () => {
  let attempts = 0
  const file = noticeReporter(origin, 'job', () => {
    if (++attempts === 1) throw Error('disk full')
    return attempts
  })
  assert.equal(file(payload).success, false)
  assert.equal(file(payload).success, true)
  for (const summary of ['second', 'third'])
    assert.equal(file({ ...payload, summary }).success, true)
  assert.equal(file({ ...payload, summary: 'fourth' }).success, false)
  assert.equal(attempts, 4)
})
