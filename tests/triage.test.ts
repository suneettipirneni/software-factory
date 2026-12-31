import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyBoard, type Issue } from '../shared/board.ts'
import { all, indexIssues, searchIssues, type Sort } from '../src/board/issueQuery.ts'
test('triage qualifiers combine with text and track unresolved links outside the filtered set', () => {
  const base: Issue = {
    id: 'ISS-1',
    title: 'Checkout',
    kind: 'bug',
    priority: 'urgent',
    description: '',
    column: 'doing',
    history: [],
    assignee: 'dev',
    labels: ['Needs review'],
  }
  const other: Issue = {
    ...base,
    id: 'ISS-2',
    column: 'backlog',
    priority: 'low',
    blockedBy: ['ISS-1'],
    parent: 'ISS-1',
    labels: [],
    assignee: undefined,
    due: '2027-01-01',
    history: [{ text: 'mobile view', actor: 'You', at: 123, comment: true }],
  }
  const board = { ...emptyBoard(), issues: [base, other] }
  const find = (query: string, sort: Sort = 'newest') =>
    searchIssues(board, indexIssues(board), { ...all, query }, new Map([['dev', 'Ari']]), sort).map(
      (i) => i.id,
    )
  assert.deepEqual(find('label:"needs review" assignee:ari type:bug -priority:low'), ['ISS-1'])
  assert.deepEqual(find('is:blocked no:assignee parent:iss-1 "mobile view"'), ['ISS-2'])
  assert.deepEqual(find('', 'priority'), ['ISS-1', 'ISS-2'])
  assert.deepEqual(find('', 'due'), ['ISS-2', 'ISS-1'])
  assert.deepEqual(find('constructor:test'), [])
  base.column = 'done'
  assert.deepEqual(find('is:blocked'), [])
  assert.deepEqual(find('-is:open'), ['ISS-1'])
})
