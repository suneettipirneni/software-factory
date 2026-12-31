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
