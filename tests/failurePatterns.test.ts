import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Entry, Task } from '../src/tasks/types.ts'
import { draftRunbook, recurringFailures } from '../src/workspace/failurePatterns.ts'

function failed(text = 'Run  pnpm test'): Entry {
  return { kind: 'tool', text, toolState: 'output-error', detail: 'private diagnostic' }
}

function session(id: number, entries: Entry[] = [failed()]): Task {
  return {
    id,
    title: 'private title',
    repo: 'private project',
    branch: 'main',
    stage: 'Review',
    source: 'Codex',
    agent: 'Codex',
    seconds: 10,
    entries,
  }
}

test('one session with multiple failures, duplicates and missing status never imply recurrence', () => {
  const one = session(1, [failed(), failed()])
  assert.deepEqual(recurringFailures([]), [])
  assert.deepEqual(
    recurringFailures([
      one,
      one,
      session(2, [
        { ...failed(), toolState: undefined },
        { ...failed(), toolState: 'input-available' },
        { ...failed(), kind: 'status' },
      ]),
    ]),
    [],
  )
})

test('sessions are isolated by project and source even in the all-projects view', () => {
  const groups = recurringFailures([
    session(1),
    { ...session(2), repo: 'Private project' },
    { ...session(3), source: 'Demo' },
    session(4),
  ])
  assert.deepEqual(
    groups.map((g) => g.sessions.map((hit) => hit.task.id)),
    [[1, 4]],
  )
})

test('only the display prefix varies, preserving case, shell, arguments, quoting and clipping', () => {
  const commands = [
    'Run  pnpm test',
    'Run pnpm Test',
    'Run pnpm test:unit',
    'Run pnpm test -- X',
    'Run pnpm test -- x',
    'Run pnpm test -- "a b"',
    'Run pnpm test -- "a  b"',
    "Run /bin/zsh -lc 'pnpm test'",
  ]
  const tasks = commands.map((command, i) => session(i, [failed(command)]))
  for (const text of ['Run    ', 'Read .env', 'Run ' + 'x'.repeat(63996)]) {
    tasks.push(session(tasks.length, [failed(text)]), session(tasks.length + 1, [failed(text)]))
  }
  assert.deepEqual(recurringFailures(tasks), [])
  tasks.push(session(99, [failed('Run pnpm test')]))
  assert.deepEqual(
    recurringFailures(tasks).map((g) => g.command),
    ['pnpm test'],
  )
})

test('rank by unique sessions, preserve exact failed steps and only count final successful retries', () => {
  const pass: Entry = { ...failed(), toolState: 'output-available' }
  const lint = failed('Run pnpm lint')
  const error = failed()
  const groups = recurringFailures([
    session(1, [lint, lint, lint, error, pass, error]),
    session(2, [pass, error, pass]),
    session(3, [error, { ...pass, text: 'Run pnpm lint' }, lint, lint]),
  ])
  assert.deepEqual(
    groups.map((g) => [g.command, g.sessions.length, g.failures, g.recovered]),
    [
      ['pnpm test', 3, 4, 1],
      ['pnpm lint', 2, 5, 0],
    ],
  )
  assert.equal(groups[0].sessions[0].failures[1], error)
  assert.equal(groups[0].sessions[0].retry.status, 'failed')
  assert.deepEqual(groups[0].sessions[1].retry, { status: 'passed', entry: pass })
})

test('runbooks contain only categories and counts derived from session history', () => {
  for (const command of [
    'Run pnpm test --token=private',
    'Run private-script',
    "Run /bin/zsh -lc 'pnpm test private'",
  ]) {
    const [group] = recurringFailures([
      session(1, [failed(command)]),
      session(2, [failed(command)]),
    ])
    const markdown = draftRunbook(group)
    assert.doesNotMatch(markdown, /private|token|pnpm|zsh|SF-/)
    assert.match(markdown, /2 failures across 2 sessions/)
    assert.match(markdown, /## Reproduce/)
    assert.match(markdown, /## Verify/)
  }
})

test('retry transitions follow transcript order even if an older attempt finishes late', () => {
  const pass: Entry = { ...failed(), toolState: 'output-available' }
  const pending: Entry = { ...failed(), toolState: 'input-available' }
  function latest(entries: Entry[]) {
    const [group] = recurringFailures([session(1, entries), session(2)])
    return [group.sessions[0].retry.status, group.recovered]
  }
  assert.deepEqual(latest([failed()]), ['failed', 0])
  assert.deepEqual(latest([failed(), pending]), ['retrying', 0])
  assert.deepEqual(latest([failed(), pass]), ['passed', 1])
  assert.deepEqual(latest([failed(), pass, pending]), ['retrying', 0])
  assert.deepEqual(latest([failed(), pass, failed()]), ['failed', 0])
  assert.deepEqual(latest([failed(), pending, pass]), ['passed', 1])
  assert.deepEqual(latest([failed(), failed(), pass]), ['passed', 1])
})
