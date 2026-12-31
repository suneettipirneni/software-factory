import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { boardService, managerChanges, type BoardJournal } from '../server/board.ts'
import { boardIntent } from '../shared/boardIntent.ts'
import { emptyBoard, applyBoard, type BoardAction } from '../shared/board.ts'
import type { RecordItem, TeamPost } from '../shared/contracts.ts'

const agents: RecordItem[] = [
  { kind: 'Agents', id: 'lead', name: 'Jo', body: 'Plan' },
  { kind: 'Agents', id: 'build', name: 'Cam', body: 'Build' },
]
const post: TeamPost = {
  id: crypto.randomUUID(),
  repo: 'local/demo',
  author: 'You',
  created: 1,
  channel: 'general',
  body: 'Create a ticket for export',
}
const create = { type: 'create', title: 'Export' } as const
const plan = (...actions: BoardAction[]) => ({ actions, reply: 'Saved' })

test('mentions and polite questions can be answered without authorizing a plan', () => {
  const board = emptyBoard()
  for (const body of [
    '@Jo, what is in the backlog?',
    '@Jo: can you show me ISS-1?',
    'Could you please list our tasks?',
    'Who owns this sprint?',
  ]) {
    const question = { ...post, body }
    assert.equal(boardIntent(body), 'read')
    assert.throws(() => managerChanges(board, plan(create), question, agents, 'Jo'), /Questions/)
    const answer = managerChanges(board, { reply: 'None', actions: [] }, question, agents, 'Jo')
    assert.equal(answer.board, board)
    assert.deepEqual(answer.receipt.issues, [])
  }
  for (const body of [
    'Implement ISS-1',
    'Deploy ISS-1',
    'Never move ISS-1',
    'Add a ticket to Jira',
    '@Jo, thanks',
  ])
    assert.equal(boardIntent(body), undefined)
})

test('a manager can create related records in one batch; invalid later steps never change the starting board', () => {
  const initial = emptyBoard()
  const request = {
    ...post,
    body: '@Jo, plan an epic and a sprint, file an export issue and block it.',
  }
  const batch = plan(
    { type: 'epic', title: 'Reports' },
    { type: 'sprint', title: 'Week one' },
    { type: 'startSprint', id: '$sprint' },
    { ...create, epic: '$epic', sprint: '$sprint', assignee: 'build' },
    { type: 'update', id: '$issue', changes: { priority: 'high', blocked: 'Missing sample' } },
    { type: 'comment', id: '$issue', text: '    export.csv  ' },
  )
  const { board, receipt } = managerChanges(initial, batch, request, agents, 'Jo')
  assert.equal(board.sprints[0].phase, 'active')
  const [item] = board.issues
  assert.equal(item.epic, board.epics[0].id)
  assert.equal(item.sprint, board.sprints[0].id)
  assert.equal(item.source, post.id)
  assert.equal(item.assignee, 'build')
  assert.equal(item.blocked, 'Missing sample')
  assert.equal(item.priority, 'high')
  assert.equal(item.history.at(-1)?.text, '    export.csv  ')
  assert.ok(item.history.every((h) => h.actor === 'Jo'))
  assert.deepEqual(receipt, { author: 'Jo', post: post.id, issues: [item.id], body: 'Saved' })
  assert.throws(
    () =>
      managerChanges(
        initial,
        plan(...batch.actions, { type: 'update', id: '$issue', changes: { column: 'done' } }),
        request,
        agents,
        'Jo',
      ),
    /blocker/,
  )
  assert.deepEqual(initial, emptyBoard())
})

test('explicit IDs limit manager edits, links and comments while allowing aliases created in the same plan', () => {
  let board = emptyBoard()
  for (const action of [
    create,
    create,
    { type: 'epic', title: 'Other' },
    { type: 'sprint', title: 'Another' },
  ] as const)
    board = applyBoard(board, action, agents, 1, 'You')
  const move = { type: 'update', id: 'ISS-1', changes: { column: 'ready' } } as const
  const run = (...actions: BoardAction[]) =>
    managerChanges(
      board,
      plan(...actions),
      { ...post, body: 'Move iss-1 to ready and create a new sprint and issue' },
      agents,
      'Jo',
    )
  for (const other of [
    { ...move, id: 'ISS-2' },
    { type: 'comment', id: 'ISS-2', text: 'Oops' },
    { type: 'editEpic', id: 'EP-1', title: 'New', description: '' },
    { type: 'startSprint', id: 'SP-1' },
    { ...move, changes: { epic: 'EP-1' } },
  ] as const)
    assert.throws(() => run(move, other), /outside/)
  assert.equal(board.issues[0].column, 'backlog')
  const result = run(
    move,
    { type: 'sprint', title: 'New' },
    { ...create, sprint: '$sprint' },
    { type: 'comment', id: '$issue', text: 'Ready' },
  )
  assert.deepEqual(result.receipt.issues, ['ISS-1', 'ISS-3'])
  assert.equal(result.board.issues[2].sprint, 'SP-2')
})

test('issue codes can link to the current sprint and a quoted epic without authorizing unrelated edits', () => {
  let board = emptyBoard()
  for (const action of [
    create,
    { type: 'sprint', title: 'Current' },
    { type: 'sprint', title: 'Later' },
    { type: 'startSprint', id: 'SP-1' },
    { type: 'epic', title: 'Exports' },
  ] as const)
    board = applyBoard(board, action, agents, 1, 'You')
  const move = (sprint: string) =>
    managerChanges(
      board,
      plan({ type: 'update', id: 'ISS-1', changes: { sprint, epic: 'EP-1' } }),
      { ...post, body: 'Move ISS-1 into the active sprint and epic "Exports".' },
      agents,
      'Jo',
    )
  assert.equal(move('SP-1').board.issues[0].sprint, 'SP-1')
  assert.throws(() => move('SP-2'), /outside/)
})

// The real service parses a small local app-server response. No login, model
// requests or workspace data are used.
const fixture = `#!/usr/bin/env node
const send = value=>console.log(JSON.stringify(value))
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params}=JSON.parse(line)
 if(method==='initialize')send({id,result:{}})
 if(method==='thread/start'){
   if(!params.ephemeral || params.sandbox!=='read-only'||params.model!=='fixture')process.exit(1)
   send({id,result:{model:params.model,approvalPolicy:'never',sandbox:{type:'readOnly',networkAccess:false},thread:{id:crypto.randomUUID(),ephemeral:true}}})
 }
 if(method==='turn/start'){
   send({method:'turn/started',params:{turn:{id:'fixture'}}})
   send({method:'item/completed',params:{item:{type:'agentMessage',id:'result',text:JSON.stringify({actions:[{type:'create',title:'Export'}],reply:'Created export'})}}})
   send({method:'turn/completed',params:{turn:{status:'completed'}}})
 }
})
`

function setup(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'manager-'))
  const binary = join(cwd, 'fixture.cjs')
  writeFileSync(binary, fixture, { mode: 0o700 })
  const home = process.env.HOME
  process.env.HOME = cwd
  const project = 'local/' + basename(cwd)
  const request = { ...post, repo: project }
  const manage = { project, revision: 0, action: { type: 'manage', post: request.id } }
  let journal: BoardJournal | undefined
  const state = { posts: [request], turns: 0, gate: Promise.resolve() }
  const service = boardService({
    cwd,
    binary,
    check: () => {},
    catalog: async () => {
      state.turns++
      await state.gate
      return [{ id: 'fixture', default: true, efforts: ['medium'] }]
    },
    storage: {
      readProduction: () => undefined,
      profiles: () => agents,
      readBoard: () => journal,
      saveBoard: (_project, body) => {
        journal = body
      },
      goalPosts: () => state.posts,
    },
  })
  t.after(() => {
    service.close()
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
    rmSync(cwd, { recursive: true, force: true })
  })
  return {
    project,
    request,
    manage,
    state,
    service,
    read: () => service.handle({ project, action: { type: 'read' } }),
  }
}

test('service rejects unsupported or stale commands before launching, then rechecks authorization on receipt replay', async (t) => {
  const { service, state, request, manage, read } = setup(t)
  const { handle } = service
  await assert.rejects(handle({ ...manage, project: 'another' }), /own project/)
  await assert.rejects(handle({ ...manage, revision: 5 }), /changed/)
  await assert.rejects(handle({ ...manage, action: { type: 'delete', id: 'ISS-1' } }))
  await assert.rejects(handle({ ...manage, action: { ...create, source: request.id } }), /Team/)
  assert.equal(state.turns, 0)
  const created = await handle(manage)
  assert.equal(created.board.issues[0].source, request.id)
  assert.deepEqual(await handle(manage), created)
  for (const posts of [
    [],
    [request, request],
    [{ ...request, author: 'Jo' }],
    [{ ...request, assignment: true }],
    [{ ...request, task: 7 }],
    [{ ...request, repo: 'foreign' }],
    [{ ...request, body: 'Just chat' }],
  ]) {
    state.posts = posts
    await assert.rejects(handle(manage), /explicit request/)
  }
  assert.equal(state.turns, 1)
  assert.equal((await read()).board.issues.length, 1)
})

test('another edit while the manager is planning invalidates the response and releases the busy guard', async (t) => {
  const { state, service, project, manage, read } = setup(t)
  let resume!: () => void
  state.gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  const job = service.handle(manage)
  assert.equal(service.busy(), true)
  await assert.rejects(service.handle(manage), /already updating/)
  const edited = await service.handle({
    project,
    revision: 0,
    action: { ...create, title: 'Operator edit' },
  })
  resume()
  await assert.rejects(job, /changed during planning/)
  assert.equal(service.busy(), false)
  assert.deepEqual(await read(), edited)
  await assert.rejects(service.handle({ ...manage, action: create }), /changed/)
  service.close()
  await assert.rejects(read(), /abort/i)
})

test('replacing an authorized request mid-turn cannot publish the original proposal or a receipt', async (t) => {
  const { state, request, service, manage, read } = setup(t)
  const job = service.handle(manage)
  state.posts = [{ ...request, body: 'Create a ticket for another task' }]
  await assert.rejects(job, /changed during planning/)
  assert.equal(service.busy(), false)
  assert.deepEqual((await read()).board, emptyBoard())
  state.posts = [request]
  const result = await service.handle(manage)
  assert.equal(result.board.issues.length, 1)
  assert.equal(state.turns, 2)
})
