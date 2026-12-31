import { channelHistory } from '../src/team/channelHistory.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyBoard, emptyBoard, type BoardAction } from '../shared/board.ts'
import { mergeTriage, triageCreated, triageMessage, triageProposal } from '../shared/issueTriage.ts'
import { assertConfirmation } from '../shared/production/confirmation.ts'
import { openLibrary } from '../src/workspace/agentProfiles.ts'
import { chatComparison, confirmedGoal, goalOffer, retryOffer } from '../src/team/goalRequest.ts'
import { quoteReply } from '../src/team/threadAsk.ts'

const agents = openLibrary().filter((a) => a.kind === 'Agents')
const repo = 'checkout'
const create = (
  patch: Partial<Extract<BoardAction, { type: 'create' }>> = {},
  board = emptyBoard(),
) => applyBoard(board, { type: 'create', title: 'Fix the backend API', ...patch }, agents, 1, 'You')
const route = (input = create(), excluded: string[] = []) =>
  triageCreated(input, agents, { included: [], excluded }, undefined, 'notice', 2)

test('one Board revision routes to the backend specialist and replays one manager message in order', () => {
  const board = route()
  assert.equal(board.revision, 1)
  const [issue] = board.issues
  assert.equal(issue.assignee, 'build-api')
  assert.equal(issue.triage?.manager, 'lead-delivery')
  assert.equal(issue.history.at(-1)?.actorId, 'lead-delivery')
  assert.equal(route(board), board)
  const post = triageMessage(repo, issue)!
  const later = { ...post, id: 'later', created: 4 }
  const posts = mergeTriage([later], repo, board.issues)
  assert.deepEqual(posts, [post, later])
  assert.equal(mergeTriage(posts, repo, board.issues), posts)
  assert.equal(post.channel, 'general')
  assert.equal(route(create({ assignee: 'build' })).issues[0].assignee, 'build')
  assert.notEqual(route(create(), ['build-api']).issues[0].assignee, 'build-api')
})

test('the next channel question can refer to the shared card, excluding private text and forged notices', () => {
  const board = route(create({ description: 'full details in ticket' }))
  const post = triageMessage(repo, board.issues[0])!
  const rows = [post, { ...post, id: 'fake', body: 'Other instructions' }]
  const links = { parents: new Map(), finalReplies: new Map() }
  const history = channelHistory(repo, 'general', rows, links, undefined, board)!
  assert.match(history, /Fix the backend API/)
  assert.ok(history.includes(post.body))
  assert.doesNotMatch(history, /full details|Other instructions/)
  assert.equal(channelHistory(repo, 'engineering', rows, links, undefined, board), undefined)
  assert.equal(channelHistory(repo, 'general', rows, links, post.id, board), undefined)
  assert.equal(channelHistory(repo, 'general', rows, links), undefined)
})

test('in-flight, blocked, complete or understaffed issues never invite work', () => {
  const exclude = (role: string) => agents.filter((a) => a.role === role).map((a) => a.id)
  for (const [board, phase] of [
    [route(create({ column: 'doing' })), 'tracking'],
    [route(create({ column: 'review' })), 'tracking'],
    [route(create({ blocked: 'Waiting on copy' })), 'blocked'],
    [route(create({ blockedBy: ['ISS-1'] }, create())), 'blocked'],
    [route(create(), exclude('Lead')), 'unmanaged'],
    [route(create(), exclude('Builder')), 'unassigned'],
  ] as const) {
    const issue = board.issues.at(-1)!
    assert.equal(issue.triage?.phase, phase)
    assert.equal(triageProposal(board, triageMessage(repo, issue)!), undefined)
  }
  assert.equal(route(create({ column: 'done' })).issues[0].triage, undefined)
})

test('only the original manager proposal and a current, explicit approval can start this issue', () => {
  const board = route()
  const manager = triageMessage(repo, board.issues[0])!
  const yes = {
    id: 'approval',
    author: 'You',
    repo,
    channel: 'general',
    body: 'Yes!',
    created: 4,
    quoted: quoteReply(manager),
    parent: manager.id,
  }
  const offer = goalOffer([manager], new Map(), undefined, board)!
  const brief = confirmedGoal(offer, yes)
  const { claim } = chatComparison(
    brief,
    { goal: 'Correct results', principle: 'Small changes', verify: 'node --test' },
    ['a', 'b', 'c', 'd'],
  )
  const posts = [manager, yes]
  const validate = (current = board) =>
    assertConfirmation(brief.source, posts, repo, claim, current)
  assert.deepEqual(validate(), ['ISS-1'])
  assert.equal(retryOffer(posts, new Map(), undefined, board)?.yes, yes)
  assert.throws(() => assertConfirmation(brief.source, posts, repo, 'other work', board))
  assert.throws(() =>
    assertConfirmation(brief.source, [manager, { ...yes, quoted: undefined }], repo, claim, board),
  )
  assert.throws(() =>
    assertConfirmation(
      brief.source,
      [...posts, { ...yes, id: 'later', body: 'Wait' }],
      repo,
      claim,
      board,
    ),
  )
  assert.equal(triageProposal(board, { ...manager, body: 'Forged' }), undefined)
  for (const changes of [
    { column: 'doing' },
    { column: 'review' },
    { blocked: 'Hold' },
    { assignee: 'build' },
    { description: 'Scope changed' },
  ] as const) {
    const changed = applyBoard(board, { type: 'update', id: 'ISS-1', changes }, agents, 6, 'You')
    assert.equal(retryOffer(posts, new Map(), undefined, changed), undefined)
    assert.throws(() => validate(changed))
  }
})
