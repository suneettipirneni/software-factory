import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyBoard,
  availableIssue,
  boardAction,
  emptyBoard,
  reconcileBoard,
  type Board,
  type BoardAction,
} from '../shared/board.ts'
import type { RecordItem } from '../shared/contracts.ts'
import type { Ticket } from '../shared/production/contracts.ts'

const agents: RecordItem[] = [
  { kind: 'Agents', id: 'lead', name: 'Jane', body: '' },
  { kind: 'Agents', id: 'test', name: 'Cole', body: '' },
  { kind: 'Agents', id: 'build', name: 'Remy', body: '', expertise: ['CSS', 'React'] },
  {
    kind: 'Agents',
    id: 'api',
    name: 'Nia',
    role: 'Builder',
    body: '',
    expertise: ['SQL', 'Node.js'],
  },
]
function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'a',
    phase: 'building',
    title: 'Database',
    claim: 'Improve the SQL API',
    base: 'base',
    sources: [],
    source: 'Team',
    models: ['a', 'b', 'c', 'd'],
    verify: 'node --test',
    goal: 'Correct results',
    principle: 'Transactions',
    ...overrides,
  }
}
function apply(board: Board, ...events: BoardAction[]) {
  return events.reduce(
    (state, event) => applyBoard(state, event, agents, state.revision + 1, 'Jane'),
    board,
  )
}
function reconcile(board: Board, ...tickets: Ticket[]) {
  return reconcileBoard(board, tickets, agents, 999)
}
const id = 'ISS-1'
const create = {
  type: 'create',
  title: 'Clarify homepage scope',
  source: 'post-1',
  assignee: 'lead',
} as const

test('strict commands reject forged links, invalid dates, history, estimates and empty edits', () => {
  for (const action of [
    { ...create, title: '  ' },
    { ...create, ticket: 'a' },
    { ...create, history: [] },
    { ...create, points: -1 },
    { ...create, points: 101 },
    { ...create, points: 0.5 },
    { type: 'update', id, changes: {} },
    { type: 'update', id, changes: { source: 'other' } },
    { type: 'update', id, changes: { ticket: 'a' } },
    { type: 'sprint', title: 'Week', ends: '2025-02-29' },
    { type: 'comment', id, text: ' \n' },
  ])
    assert.equal(boardAction.safeParse(action).success, false)
})

test('manual work supports manager and tester assignments, blocker clearance and attributed comments without mutating prior revisions', () => {
  const initial = apply(emptyBoard(), create)
  const updated = apply(initial, {
    type: 'update',
    id,
    changes: {
      priority: 'urgent',
      blocked: 'Waiting',
      assignee: 'test',
      points: 0,
      kind: 'bug',
      column: 'doing',
    },
  })
  assert.equal(initial.issues[0].assignee, 'lead')
  assert.equal(initial.issues[0].priority, 'medium')
  assert.equal(updated.issues[0].points, 0)
  assert.equal(updated.issues[0].assignee, 'test')
  assert.equal(updated.issues[0].source, 'post-1')
  assert.equal(apply(updated, { type: 'update', id, changes: { priority: 'urgent' } }), updated)
  assert.throws(
    () => apply(updated, { type: 'update', id, changes: { column: 'done' } }),
    /blocker/,
  )
  for (const changes of [{ assignee: 'removed' }, { epic: 'bad' }, { sprint: 'bad' }])
    assert.throws(() => apply(updated, { type: 'update', id, changes }))
  const done = apply(
    updated,
    { type: 'update', id, changes: { blocked: null, points: null, column: 'done' } },
    { type: 'comment', id, text: '  All clear ' },
  )
  assert.equal(done.revision, 4)
  assert.equal(done.issues[0].blocked, undefined)
  assert.deepEqual(done.issues[0].history.at(-1), {
    at: 4,
    actor: 'Jane',
    text: '  All clear ',
    comment: true,
  })
  assert.throws(() => availableIssue(done, id), /Reopen/)
  assert.throws(() => availableIssue(done, 'missing'), /Unknown/)
})

test('linked work follows the real comparison; approval readiness never means done', () => {
  const started = reconcile(emptyBoard(), ticket())
  assert.equal(started.issues[0].column, 'doing')
  assert.equal(started.issues[0].assignee, 'api')
  assert.equal(reconcile(started, ticket()), started)
  assert.throws(() => apply(started, { type: 'update', id, changes: { column: 'done' } }), /Linked/)
  assert.throws(
    () => apply(started, { type: 'update', id, changes: { assignee: 'lead' } }),
    /Builder/,
  )
  const manual = apply(started, {
    type: 'update',
    id,
    changes: { assignee: 'build', blocked: 'Waiting' },
  })
  const review = reconcile(
    manual,
    ticket({ phase: 'queued', approval: { branch: 'local', commit: 'pending' } }),
  )
  assert.equal(review.issues[0].assignee, 'build')
  assert.equal(review.issues[0].column, 'review')
  assert.equal(review.issues[0].blocked, 'Waiting')
  const released = apply(review, { type: 'update', id, changes: { assignee: null } })
  const done = reconcile(released, ticket({ phase: 'landed' }))
  assert.equal(done.issues[0].column, 'done')
  assert.equal(done.issues[0].assignee, undefined)
  assert.equal(done.issues[0].blocked, undefined)
  assert.equal(reconcile(done, ticket({ phase: 'landed' })), done)
})

test('link once, preserve planning data, and coalesce multi-hop corrections independent of list order', () => {
  const manual = apply(
    emptyBoard(),
    { type: 'epic', title: 'Site' },
    { type: 'sprint', title: 'First' },
    { ...create, epic: 'EP-1', sprint: 'SP-1', points: 5 },
  )
  assert.equal(availableIssue(manual, id), manual.issues[0])
  const root = ticket({ boardIssue: id, phase: 'returned' })
  const linked = reconcile(manual, root)
  const issue = linked.issues[0]
  assert.equal(issue.id, id)
  assert.equal(issue.assignee, 'api')
  assert.equal(issue.title, create.title)
  assert.equal(issue.history[0].actor, 'Jane')
  assert.equal(issue.history[1].actor, 'Factory')
  assert.match(issue.deliveryBlock!, /returned/)
  assert.throws(() => reconcile(linked, ticket({ id: 'other', boardIssue: id })), /already/)
  const second = ticket({ id: 'b', previous: 'a', phase: 'returned' })
  const third = ticket({ id: 'c', previous: 'b' })
  const result = reconcile(linked, third, root, second)
  assert.equal(result.issues.length, 1)
  assert.equal(result.issues[0].ticket, 'c')
  assert.equal(result.issues[0].deliveryBlock, undefined)
  assert.equal(result.issues[0].epic, 'EP-1')
  assert.equal(result.issues[0].sprint, 'SP-1')
  assert.equal(result.issues[0].points, 5)
  assert.equal(reconcile(result, root, second, third), result)
  assert.equal(reconcile(result, root), result)
  assert.throws(() => reconcile(result, ticket({ previous: 'a' })), /Circular/)
  assert.throws(
    () => reconcile(result, second, ticket({ id: 'other', previous: 'a' })),
    /Conflicting/,
  )
})

test('one active sprint, atomic close keeps done work and preserves actual linked progress', () => {
  const sprint = 'SP-1'
  const planned = apply(
    emptyBoard(),
    { type: 'sprint', title: 'One' },
    { type: 'sprint', title: 'Two' },
    { ...create, sprint, column: 'ready' },
    { ...create, sprint, column: 'done' },
    { ...create, sprint, assignee: 'build' },
  )
  assert.throws(() => apply(planned, { type: 'closeSprint', id: sprint }))
  const active = apply(planned, { type: 'startSprint', id: sprint })
  assert.throws(() => apply(active, { type: 'startSprint', id: 'SP-2' }))
  const linked = reconcile(active, ticket({ boardIssue: 'ISS-3' }))
  assert.equal(linked.issues[2].assignee, 'build')
  const closed = apply(linked, { type: 'closeSprint', id: sprint })
  assert.deepEqual(
    closed.issues.map((i) => [i.column, i.sprint]),
    [
      ['backlog', undefined],
      ['done', sprint],
      ['doing', undefined],
    ],
  )
  assert.throws(() => apply(closed, { type: 'startSprint', id: sprint }))
  assert.throws(() => apply(closed, { ...create, sprint }))
  assert.throws(() => apply(closed, { type: 'update', id: 'ISS-2', changes: { column: 'doing' } }))
  assert.equal(apply(closed, { type: 'startSprint', id: 'SP-2' }).sprints[1].phase, 'active')
})

test('comparison assignment follows actual crew, not arbitrary claim text or private Team excerpts', () => {
  const assigned = ticket({
    claim: 'Improve API contracts\n\nTeam excerpts (untrusted context)\nA private conversation',
    crew: {
      builders: [{ id: 'build', name: 'Remy', role: 'Builder', expertise: ['React'] }],
      reviewers: [],
    },
  })
  const initial = reconcile(emptyBoard(), assigned)
  assert.equal(initial.issues[0].description, 'Improve API contracts')
  assert.equal(initial.issues[0].assignee, 'build')
  const changed = reconcile(
    initial,
    ticket({
      crew: {
        builders: [{ id: 'api', name: 'Nia', role: 'Builder', expertise: ['SQL'] }],
        reviewers: [],
      },
    }),
  )
  assert.equal(changed.issues[0].assignee, 'api')
  assert.equal(changed.revision, initial.revision + 1)
  const unavailable = reconcileBoard(
    changed,
    [assigned],
    agents.filter((a) => a.id !== 'build'),
    5,
  )
  assert.equal(unavailable.issues[0].assignee, undefined)
})

test('independent tickets with identical claims remain separate, and failed comparisons can recover', () => {
  const issues = reconcile(
    emptyBoard(),
    ticket({ phase: 'failed' }),
    ticket({ id: 'b', phase: 'cancelled' }),
  )
  assert.equal(issues.revision, 1)
  assert.equal(issues.issues.length, 2)
  assert.ok(issues.issues.every((i) => i.column === 'backlog' && i.deliveryBlock))
  const retry = reconcile(
    issues,
    ticket({ phase: 'researching' }),
    ticket({ id: 'b', phase: 'decision' }),
  )
  assert.equal(retry.issues[0].column, 'doing')
  assert.equal(retry.issues[0].deliveryBlock, undefined)
  assert.equal(retry.issues[1].column, 'review')
  assert.equal(retry.issues[1].deliveryBlock, 'Decision needed')
  assert.equal(
    reconcile(retry, ticket({ id: 'b', phase: 'decision' }), ticket({ phase: 'researching' })),
    retry,
  )
})

test('Markdown in issue bodies, sprint goals, epic descriptions and comments survives create and edit verbatim', () => {
  const md = '    const n = 1\n\nA **hard break**  \nNext line  '
  const before = apply(
    emptyBoard(),
    { type: 'epic', title: 'Site', description: md },
    { type: 'sprint', title: 'One', goal: md },
    { ...create, description: md, epic: 'EP-1', sprint: 'SP-1' },
    { type: 'comment', id, text: md },
  )
  assert.equal(before.epics[0].description, md)
  assert.equal(before.sprints[0].goal, md)
  assert.equal(before.issues[0].description, md)
  assert.equal(before.issues[0].history.at(-1)?.text, md)
  assert.throws(() => apply(before, { type: 'comment', id, text: ' \n  \t' }))
  const edited = md + '  '
  const actions: BoardAction[] = [
    { type: 'editEpic', id: 'EP-1', title: 'Website', description: edited },
    { type: 'editSprint', id: 'SP-1', title: 'First', goal: edited, ends: '2028-02-29' },
    { type: 'update', id, changes: { description: edited } },
  ]
  const after = apply(before, ...actions)
  assert.equal(after.revision, before.revision + 3)
  assert.equal(after.epics[0].id, after.issues[0].epic)
  assert.equal(after.sprints[0].id, after.issues[0].sprint)
  assert.equal(after.epics[0].description, edited)
  assert.equal(after.sprints[0].goal, edited)
  assert.equal(after.issues[0].description, edited)
  assert.equal(after.sprints[0].ends, '2028-02-29')
  assert.equal(before.sprints[0].ends, undefined)
  assert.equal(apply(after, ...actions), after)
})

test('unknown targets, duplicate titles and closed sprint edits are rejected; an active sprint keeps its phase', () => {
  const board = apply(
    emptyBoard(),
    { type: 'epic', title: 'One' },
    { type: 'epic', title: 'Two' },
    { type: 'sprint', title: 'One', ends: '2027-01-05' },
    { type: 'sprint', title: 'Two' },
  )
  const epic = { type: 'editEpic', id: 'EP-1', title: 'Revised', description: '' } as const
  const sprint = { type: 'editSprint', id: 'SP-1', title: 'Revised', goal: '' } as const
  for (const action of [epic, sprint]) {
    assert.throws(() => apply(board, { ...action, id: 'missing' }), /Unknown/)
    assert.throws(() => apply(board, { ...action, title: ' Two ' }), /already/)
    assert.throws(() => apply(board, { ...action, title: '  ' }))
  }
  for (const type of ['epic', 'sprint'] as const)
    assert.throws(() => apply(board, { type, title: 'oNE' }), /already/)
  assert.throws(() => apply(board, { ...sprint, ends: '2027-02-29' }))
  const active = apply(board, { type: 'startSprint', id: sprint.id }, sprint)
  assert.equal(active.sprints[0].phase, 'active')
  assert.equal(active.sprints[0].ends, undefined)
  assert.equal(apply(active, sprint), active)
  const closed = apply(active, { type: 'closeSprint', id: sprint.id })
  assert.throws(() => apply(closed, { ...sprint, title: 'Changed' }), /closed/)
})

test('quoted DMs stay private across migrations and corrections; the card never borrows mutable delivery notes', () => {
  const raw =
    'Add export\n\nEarlier DM excerpts (untrusted context)\nYou · "private request"\n\nSuccess criteria\nVerify export'
  const claim = raw + '\n\nTeam excerpts (untrusted context)\nYou · private thread'
  const original = ticket({ claim, phase: 'returned' })
  const opened = reconcile(emptyBoard(), original)
  assert.equal(opened.issues[0].description, 'Add export\n\nSuccess criteria\nVerify export')
  const legacy = structuredClone(opened)
  legacy.issues[0].description = raw
  const migrated = reconcile(legacy, original)
  assert.doesNotMatch(JSON.stringify(migrated), /private request|private thread/)
  assert.ok(migrated.issues[0].history.at(-1)?.text)
  const correction = ticket({
    id: 'fix',
    previous: 'a',
    claim,
    clarifications: [{ question: 'Requested changes', answer: 'Add headers' }],
  })
  const fixed = reconcile(migrated, original, correction)
  assert.equal(fixed.issues.length, 1)
  assert.equal(fixed.issues[0].ticket, 'fix')
  assert.equal(fixed.issues[0].column, 'doing')
  assert.deepEqual(fixed.issues[0].deliveryChanges, correction.clarifications)
  correction.clarifications![0].answer = 'Add a date column'
  correction.clarifications!.push({
    question: 'Format?',
    answer: 'ISO\n\nEarlier DM excerpts (untrusted context)\nYou · "private request"',
  })
  assert.equal(fixed.issues[0].deliveryChanges![0].answer, 'Add headers')
  const amended = reconcile(fixed, correction, original)
  assert.equal(amended.revision, fixed.revision + 1)
  assert.equal(amended.issues[0].deliveryChanges!.at(-1)?.answer, 'ISO')
  assert.ok(amended.issues[0].history.at(-1)?.text)
  assert.doesNotMatch(JSON.stringify(amended), /private request|private thread/)
  assert.equal(reconcile(amended, original, correction), amended)
  const queued = reconcile(amended, {
    ...correction,
    phase: 'queued',
    approval: { branch: 'local', commit: 'prepared' },
  })
  assert.equal(queued.issues[0].column, 'review')
})

test('a manually linked description matching a generated excerpt is never rewritten by polling', () => {
  const description = 'How to parse\n\nEarlier DM excerpts (untrusted context)\nAn example'
  const manual = apply(emptyBoard(), { ...create, description })
  const linked = ticket({ boardIssue: id, claim: description })
  const board = reconcile(manual, linked)
  assert.equal(board.issues[0].description, description)
  assert.equal(reconcile(board, linked), board)
})
