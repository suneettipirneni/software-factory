import { accept, completion, menu, richItems } from '../src/team/completions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Goal } from '../shared/loops.ts'
import type { Task } from '../src/tasks/types.ts'
import { resolveLinks, workIndex, workLink, insertLink } from '../src/team/workLinks.ts'
import { emptyBoard } from '../shared/board.ts'

const repo = 'local/studio'
function fixture() {
  const opened: (string | number)[] = []
  const open = (id: string) => opened.push(id)
  const session = {
    repo,
    id: -24,
    title: 'Check availability',
    stage: 'Done',
    agent: 'Codex',
  } as Task
  const goal = {
    repo,
    id: '4f780dae-1111-4022-aaa1-111111111111',
    title: 'Reopen bookings',
    status: 'review',
  } as Goal
  const board = emptyBoard()
  board.epics.push({ id: 'EP-1', title: 'Launch', description: '' })
  board.sprints.push({ id: 'SP-1', title: 'January', goal: 'Open on time', phase: 'active' })
  board.issues.push({
    id: 'ISS-1',
    kind: 'bug',
    title: 'Fix capacity',
    description: '',
    history: [],
    priority: 'high',
    column: 'doing',
    assignee: 'dev',
  })
  const sources = {
    repo,
    board,
    owners: new Map([['dev', 'Jane']]),
    goals: [goal],
    tasks: [session, { ...session, repo: 'other', id: 33 }, { ...session, id: 34, side: true }],
    show: (task: Task) => opened.push(task.id),
    openBoard: open,
    openGoal: open,
  }
  return { index: workIndex(sources), sources, opened, goal }
}
test('Team links resolve current issue, epic, sprint, session and goal and deduplicate references', () => {
  const { index, opened, goal } = fixture()
  const result = resolveLinks(
    index,
    'iss-1, EP-1 and SP-1. SF-S24 GOAL-4f780dae ' + workLink(repo, 'ISS-1'),
    ['ISS-1'],
  )
  for (const item of result.links) item.open()
  assert.deepEqual(opened, ['ISS-1', 'EP-1', 'SP-1', -24, goal.id])
  assert.match(result.links[0].detail!, /Jane/)
  assert.equal(result.links[0].status, 'In progress')
  assert.equal(result.display.endsWith('ISS-1'), true)
})
test('missing, private, other-project, external or quoted code references never resolve', () => {
  const { index } = fixture()
  const ignored = [
    '`ISS-1`',
    '```\nSF-S24\n```',
    workLink('other', 'ISS-1'),
    'https://example.com/issues/ISS-1',
    'ISS-1-extra',
    'ISS-100',
    'SF-33',
    'SF-34',
    'path/ISS-1',
  ]
  for (const token of ignored)
    assert.deepEqual(resolveLinks(index, token), { links: [], display: token })
})
test('reject ambiguous short goals and preserve changed drafts while choosing work', () => {
  const { sources, goal } = fixture()
  const index = workIndex({
    ...sources,
    goals: [goal, { ...goal, id: goal.id.slice(0, -1) + '2' }],
  })
  assert.equal(resolveLinks(index, 'GOAL-4f780dae').links.length, 0)
  const [link] = resolveLinks(index, workLink(repo, 'GOAL-' + goal.id)).links
  const target = { body: 'See', start: 3, end: 3 }
  assert.equal(insertLink(target, 'New draft', link, index), undefined)
  assert.equal(insertLink(target, 'See', link, index)?.body, 'See GOAL-' + goal.id + ' ')
})
test('a blocked issue follows the status of its dependencies and copied URLs belong to one checkout', () => {
  const { sources } = fixture()
  const [first] = sources.board.issues
  sources.board.issues.push({ ...first, id: 'ISS-2', blockedBy: [first.id] })
  const copied = workLink('checkout-a', 'ISS-2')
  const index = () => workIndex({ ...sources, scope: 'checkout-a' })
  assert.equal(resolveLinks(index(), copied).links[0].status, 'Blocked')
  first.column = 'done'
  assert.equal(resolveLinks(index(), copied).links[0].status, 'In progress')
  assert.equal(resolveLinks(workIndex({ ...sources, scope: 'checkout-b' }), copied).links.length, 0)
})

test('typed entity prefixes complete by title or code and decorate exactly the inserted text', () => {
  const { index } = fixture()
  const catalog = { work: index, locations: [], profiles: [], channels: [] }
  for (const [token, code] of [
    ['issue:cap', 'ISS-1'],
    ['ISS-', 'ISS-1'],
    ['sprint:jan', 'SP-1'],
    ['sp-', 'SP-1'],
    ['goal:book', 'GOAL-4f780dae'],
    ['GOAL-4f', 'GOAL-4f780dae'],
    ['session:24', 'SF-S24'],
    ['SF-S', 'SF-S24'],
    ['epic:', 'EP-1'],
    ['EP-', 'EP-1'],
  ]) {
    const body = 'See (' + token + '), please.'
    const query = completion(body, 5 + token.length, catalog)!
    assert.deepEqual(query.items, [code])
    const open = menu({ phase: 'closed' }, { type: 'observe', query })
    const next = accept(open, query, code)!
    assert.equal(next.body, 'See (' + code + '), please.')
    assert.equal(next.start, next.body.indexOf(')'))
    assert.deepEqual(richItems(next.body, catalog), [
      { kind: 'work', start: 5, end: 5 + code.length },
    ])
    assert.equal(completion(next.body, next.start, catalog), undefined)
    assert.equal(resolveLinks(index, next.body).links[0].link, query.work![0].link)
  }
  for (const body of [
    '`issue:',
    'https://example.com/goal:',
    'reissue:',
    'session:33',
    'session:34',
    'an issue',
    'SF-S24',
    'issue:missing',
  ])
    assert.equal(completion(body, body.length, catalog), undefined)
})

test('suggestions reject stale destinations even with identical visible codes', () => {
  const { sources, index, goal } = fixture()
  const query = (work: typeof index) =>
    completion('goal:', 5, { work, locations: [], profiles: [], channels: [] })
  const open = menu({ phase: 'closed' }, { type: 'observe', query: query(index) })
  for (const changed of [
    workIndex({ ...sources, scope: 'another-checkout' }),
    workIndex({ ...sources, goals: [{ ...goal, id: goal.id.slice(0, -1) + '2' }] }),
    workIndex({ ...sources, goals: [] }),
  ])
    assert.equal(accept(open, query(changed), 'GOAL-4f780dae'), undefined)
})

test('inline links preserve Markdown links, URLs, paths and code while cards deduplicate', () => {
  const { index } = fixture()
  const ignored =
    '[ISS-1](https://example.com/EP-1) <https://example.com/SF-S24> https://example.com/(ISS-1) ISS-1.ts @ISS-1 #ISS-1 `ISS-1`'
  const result = resolveLinks(
    index,
    ignored + ' **ISS-1** (' + workLink(repo, 'ISS-1') + ').',
    [],
    'markdown',
  )
  assert.equal(
    result.display,
    ignored + ' **[ISS-1](#factory-work-ISS-1)** ([ISS-1](#factory-work-ISS-1)).',
  )
  assert.equal(result.links.length, 1)
})

test('session autocomplete resolves admitted issue work back to the same channel, never the goal inspector', () => {
  const { sources, goal, opened } = fixture()
  const ticket = {
    id: goal.id,
    title: 'Check refunds',
    phase: 'building',
    boardIssue: 'ISS-1',
  } as import('../shared/production/contracts.ts').Ticket
  const index = workIndex({
    ...sources,
    tickets: [ticket],
    openSession: (id) => opened.push('room:' + id),
  })
  const items = completion('session:refunds', 15, {
    profiles: [],
    channels: [],
    locations: [],
    work: index,
  })
  assert.deepEqual(items?.items, ['SF-T4f780dae'])
  const item = resolveLinks(index, 'SF-T4f780dae').links[0]
  item.open()
  assert.deepEqual(opened, ['room:' + ticket.id])
  assert.equal(resolveLinks(index, item.link).links[0], item)
})
