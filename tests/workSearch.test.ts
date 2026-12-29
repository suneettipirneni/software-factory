import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchSession, searchWork, type Results } from '../src/tasks/workSearch.ts'
import type { Task } from '../src/tasks/types.ts'

const row: Task = {
  id: 99,
  title: 'Investigate',
  repo: 'studio',
  agent: 'Codex',
  source: 'Codex',
  branch: 'dev',
  stage: 'Review',
  seconds: 100,
  entries: [
    { kind: 'user', text: 'Report missed events' },
    { kind: 'assistant', text: 'Reproduced a stale clock' },
    { kind: 'tool', text: 'pnpm verify:ci', detail: 'Assertion [failed]' },
    { kind: 'diff', text: 'src/clock.ts', detail: 'do not index the patch body' },
  ],
  evidence: 'replayed on device',
  comments: [
    {
      id: 'a',
      path: 'src/clock.ts',
      index: 1,
      resolved: true,
      body: 'Guard the timer',
      replies: [{ id: 'r', created: 3, body: 'Checked after restart' }],
    },
  ],
}
function run(rows: Task[], query: string, prior: Results = new Map()) {
  const scan = searchWork(rows, query, prior)
  for (;;) {
    const item = scan.next()
    if (item.done) return item.value
  }
}
test('routes literal work matches to the relevant tab and avoids raw patch text', () => {
  for (const [text, category, tab] of [
    ['missed events', 'Prompt', 'Transcript'],
    ['stale clock', 'Reply', 'Transcript'],
    ['verify:ci', 'Command', 'Commands'],
    ['[failed]', 'Output', 'Commands'],
    ['src/clock.ts', 'Path', 'Changes'],
    ['guard the', 'Review', 'Review'],
    ['after restart', 'Review', 'Review'],
    ['on device', 'Evidence', 'Review'],
  ]) {
    const hit = run([row], text).get(99)?.hit
    assert.equal(hit?.category, category)
    assert.equal(hit.tab, tab)
    assert.ok(hit.snippet.toLowerCase().includes(text))
  }
  assert.equal(run([row], 'patch body').get(99)?.hit, undefined)
})
test('large histories yield without truncation and find text spanning chunk boundaries', () => {
  const long = {
    ...row,
    entries: [
      {
        kind: 'assistant' as const,
        text: 'x'.repeat(16384 * 100 - 3) + 'TARGET' + 'y'.repeat(300),
      },
    ],
  }
  const search = searchWork([long], 'target', new Map())
  for (let i = 0; i < 95; i++) assert.equal(search.next().done, false)
  const hit = run([long], 'target').get(99)?.hit
  assert.ok(hit)
  assert.ok(hit.snippet.includes('TARGET'))
  assert.ok(hit.snippet.length < 120)
})
test('unchanged content caches hits and misses across timer ticks while edits and job changes invalidate them', () => {
  const rows = Array.from({ length: 10000 }, (_, id) => ({ ...row, id }))
  const first = run(rows, 'restart')
  const clock = run(
    rows.map((t) => ({ ...t, seconds: 101 })),
    'restart',
    first,
  )
  for (const [id, result] of first) assert.equal(clock.get(id), result)
  const changed = run([{ ...row, comments: [] }], 'restart', clock)
  assert.equal(changed.size, 1)
  assert.equal(changed.get(99)?.hit, undefined)
  const updated = run(
    [{ ...row, job: 'new', entries: [{ kind: 'assistant', text: 'restart' }], comments: [] }],
    'restart',
    changed,
  )
  assert.equal(updated.get(99)?.hit?.category, 'Reply')
})
test('a superseded search cannot publish after cancellation and live updates coalesce', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pages: Results[] = []
  const previous = searchSession('restart', (results) => pages.push(results))
  previous.refresh([row])
  previous.close()
  previous.refresh([row])
  t.mock.timers.tick(500)
  assert.equal(pages.length, 0)
  const session = searchSession('restart', (results) => pages.push(results))
  t.after(session.close)
  session.refresh([row])
  t.mock.timers.tick(120)
  assert.equal(pages.length, 1)
  for (let i = 0; i < 100; i++) session.refresh([{ ...row, seconds: i }])
  t.mock.timers.tick(500)
  assert.equal(pages.length, 1)
  session.refresh([{ ...row, comments: [] }])
  session.refresh([{ ...row, comments: [], entries: [{ kind: 'user', text: 'restart' }] }])
  t.mock.timers.tick(350)
  assert.equal(pages.length, 2)
  assert.equal(pages[1].get(99)?.hit?.category, 'Prompt')
})

test('Unicode case expansion preserves the source snippet and does not split emoji', () => {
  const message = (text: string) => ({ ...row, entries: [{ kind: 'assistant' as const, text }] })
  const hit = run(
    [message('İ'.repeat(100) + '😀' + 'a'.repeat(24) + 'TARGET' + 'b'.repeat(49) + '😀')],
    'target',
  ).get(row.id)?.hit
  assert.ok(hit?.snippet.includes('TARGET'))
  assert.doesNotMatch(hit!.snippet, /[\uD800-\uDFFF]/u)
  assert.equal(run([message('ΟΣ')], 'οσ').get(row.id)?.hit?.category, 'Reply')
  assert.equal(
    run([message('x'.repeat(16383) + '😀abc')], '😀abc').get(row.id)?.hit?.category,
    'Reply',
  )
})

test('ambiguous ids cannot leak across repositories or schedule perpetual refreshes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pages: Results[] = []
  const session = searchSession('restart', (page) => pages.push(page))
  t.after(session.close)
  const other = { ...row, repo: 'other', comments: [] }
  session.refresh([row, other])
  t.mock.timers.tick(120)
  assert.equal(pages[0].size, 0)
  session.refresh([{ ...row, title: 'Renamed' }, other])
  t.mock.timers.tick(1000)
  assert.equal(pages.length, 1)
  session.refresh([row])
  session.refresh([other])
  t.mock.timers.tick(120)
  assert.equal(pages[1].get(99)?.repo, 'other')
  assert.equal(pages[1].get(99)?.hit, undefined)
  session.refresh([row])
  t.mock.timers.tick(350)
  assert.equal(pages[2].get(99)?.hit?.category, 'Review')
})

test('Team findings are searchable by author, kind and body in the original session', () => {
  const teamUpdate = {
    id: crypto.randomUUID(),
    repo: row.repo,
    author: 'Sam',
    job: crypto.randomUUID(),
    kind: 'finding' as const,
    source: row.id,
    created: 1,
    body: 'Tax rounding',
  }
  const task = { ...row, entries: [{ kind: 'status' as const, text: teamUpdate.body, teamUpdate }] }
  for (const text of ['sam', 'finding', 'rounding']) {
    const hit = run([task], text).get(row.id)?.hit
    assert.equal(hit?.category, 'Team')
    assert.equal(hit.tab, 'Transcript')
    assert.ok(!run([{ ...task, repo: 'other' }], text).get(row.id)?.hit)
  }
})
