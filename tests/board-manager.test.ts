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
   const {speaker,intent,issues}=JSON.parse(params.input[0].text.split('\\n').at(-1))
   const result=intent==='read'
     ? {actions:[],reply:[speaker.name,speaker.role,issues[0].history.at(-1).text].join(' / ')}
     : {actions:[{type:'create',title:'Export'}],reply:'Created export'}
   send({method:'item/completed',params:{item:{type:'agentMessage',id:'result',text:JSON.stringify(result)}}})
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
  const state = {
    posts: [request],
    turns: 0,
    gate: Promise.resolve(),
    agents: structuredClone(agents),
  }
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
      profiles: () => state.agents,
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

test('manager recognizes tracker changes and guards every bulk target, relationship and comment edit', () => {
  const board = [create, create, create].reduce(
    (b, a) => applyBoard(b, a, agents, 1, 'You'),
    emptyBoard(),
  )
  const ids = ['ISS-2', 'ISS-1']
  const run = (body: string, ...actions: BoardAction[]) =>
    managerChanges(board, plan(...actions), { ...post, body }, agents, 'Jo')
  const bulk: BoardAction = {
    type: 'bulk',
    ids,
    changes: { labels: ['QA'], milestone: 'Beta', due: '2028-02-29' },
  }
  const request = 'Please label ISS-2 and ISS-1 QA for milestone Beta due 2028-02-29'
  const result = run(request, bulk)
  assert.deepEqual(result.receipt.issues, ids)
  assert.equal(result.board.revision, board.revision + 1)
  assert.equal(result.board.issues[0].milestone, 'Beta')
  assert.equal(result.board.issues[1].due, '2028-02-29')
  assert.equal(result.board.issues[2], board.issues[2])
  const set: BoardAction = {
    type: 'update',
    id: 'ISS-1',
    changes: { parent: 'ISS-2', blockedBy: ['ISS-2'] },
  }
  const linked = run('Link ISS-1 to parent and blocker ISS-2', set)
  assert.equal(linked.board.issues[0].parent, 'ISS-2')
  assert.throws(
    () => run('Bulk edit ISS-1', { ...bulk, changes: { priority: 'urgent' } }),
    /outside/,
  )
  assert.throws(
    () => run('Label all issues', { ...bulk, changes: { priority: 'urgent' } }),
    /outside/,
  )
  for (const changes of [
    { parent: 'ISS-3' },
    { blockedBy: ['ISS-2', 'ISS-3'] },
    { duplicateOf: 'ISS-3' },
  ])
    assert.throws(() => run(request, { ...set, changes }), /outside/)
  assert.throws(
    () => run('Edit comment on ISS-1', { type: 'editComment', id: 'ISS-1', index: 0, text: 'New' }),
    /author/,
  )
  for (const body of [
    'Reopen ISS-2',
    'Tag ISS-1 as QA',
    'Bulk close ISS-1 and ISS-2',
    'Remove label QA from ISS-1',
  ])
    assert.equal(boardIntent(body), 'change')
  for (const body of ['Which issues are overdue?', 'List milestones', 'What blocks ISS-2?'])
    assert.equal(boardIntent(body), 'read')
  for (const body of ['Implement ISS-1', 'Do not label ISS-2', 'Close ISS-2 on GitHub'])
    assert.equal(boardIntent(body), undefined)
})

test('a stale bulk request or comment edit cannot overwrite a newer revision', async (t) => {
  const { service, project, read } = setup(t)
  const submit = (revision: number, action: BoardAction) =>
    service.handle({ project, revision, action })
  await submit(0, create)
  await submit(1, create)
  const id = 'ISS-1'
  const batch: BoardAction = { type: 'bulk', ids: [id, 'ISS-2'], changes: { labels: ['checked'] } }
  const original = await submit(2, { type: 'comment', id, text: 'First' })
  await assert.rejects(submit(2, batch), /changed/)
  assert.deepEqual(await read(), original)
  const edited = await submit(3, batch)
  assert.equal(edited.board.revision, 4)
  const index = original.board.issues[0].history.findIndex(
    (entry) => entry.comment && entry.text === 'First',
  )
  assert.ok(index > 0)
  const correction: BoardAction = { type: 'editComment', id, index, text: 'Second' }
  await assert.rejects(submit(3, correction), /changed/)
  assert.deepEqual(await read(), edited)
  const saved = await submit(4, correction)
  assert.equal(saved.board.issues[0].history[index].text, 'Second')
  await assert.rejects(submit(4, correction), /changed/)
  assert.deepEqual(await read(), saved)
})

test('a DM or leading mention chooses the requested teammate; an unaddressed request still uses the manager', async (t) => {
  const { state, service, request, manage } = setup(t)
  state.agents.push({ kind: 'Agents', id: 'qa', role: 'Tester', name: 'Sam Lee', body: '' })
  for (const [channel, prefix, name, id, role] of [
    ['@build', '', 'Cam', 'build', 'Builder'],
    ['general', '@Sam Lee, ', 'Sam Lee', 'qa', 'Tester'],
    ['general', '', 'Jo', 'lead', 'Lead'],
  ]) {
    const post = { ...request, id: crypto.randomUUID(), channel, body: prefix + request.body }
    state.posts.push(post)
    const result = await service.handle({
      ...manage,
      revision: state.turns,
      action: { type: 'manage', post: post.id },
    })
    assert.equal(result.receipt?.author, name)
    const item = result.board.issues.at(-1)!
    assert.equal(item.source, post.id)
    assert.deepEqual(
      item.history.map((h) => [h.actor, h.actorId, h.role]),
      [[name, id, role]],
    )
  }
})

test('ambiguous, absent and conflicting addresses cannot silently delegate to the manager', async (t) => {
  const { state, service, request, manage } = setup(t)
  state.agents.push({ ...agents[1], id: 'another' })
  for (const [channel, prefix] of [
    ['general', '@Cam, '],
    ['@missing', ''],
    ['@build', '@Jo: '],
    ['general', '@Unknown '],
    ['general', '@Cam @Jo '],
  ]) {
    state.posts = [{ ...request, channel, body: prefix + request.body }]
    await assert.rejects(service.handle(manage), /teammate|explicit request/)
  }
  state.agents = state.agents.filter((a) => a.id !== 'lead')
  state.posts = [request]
  await assert.rejects(service.handle(manage), /manager/)
  assert.equal(state.turns, 0)
  state.posts = [{ ...request, channel: '@build' }]
  const result = await service.handle(manage)
  assert.equal(result.board.issues[0].history[0].actorId, 'build')
})

test('agent tools are project-scoped, reject identity spoofing and require a fresh revision for each write', async (t) => {
  const { service, project, state, read } = setup(t)
  const { agentFor, agentAction } = service
  state.agents.push(
    { ...agents[1], id: 'external', repo: 'local/other' },
    { ...agents[0], id: 'ref', kind: 'Knowledge' },
  )
  assert.equal(agentFor('build', 'Jo'), 'build')
  assert.equal(agentFor(undefined, 'Cam'), 'build')
  assert.equal(agentFor('missing', 'Cam'), undefined)
  const query = { action: { type: 'read' } }
  assert.deepEqual(agentAction('build', query), {
    board: emptyBoard(),
    people: [
      { id: 'lead', name: 'Jo', job: 'Lead' },
      { id: 'build', name: 'Cam', job: 'Builder' },
    ],
  })
  for (const id of ['external', 'ref', 'unknown'])
    assert.throws(() => agentAction(id, query), /unavailable/)
  for (const request of [
    { action: create },
    { revision: 0, action: { ...create, source: 'forged' } },
    { revision: 0, project, action: create },
    { revision: 0, author: 'You', action: create },
    { action: { type: 'manage', post: post.id } },
  ])
    assert.throws(() => agentAction('build', request))
  assert.deepEqual((await read()).board, emptyBoard())
  const saved = agentAction('build', { revision: 0, action: create })
  assert.equal(saved.people, undefined)
  assert.equal(saved.board.issues[0].history[0].actorId, 'build')
  assert.throws(() => agentAction('lead', { revision: 0, action: create }), /changed/)
  assert.deepEqual(await read(), saved)
  state.agents.push({ ...agents[1], id: 'second' })
  assert.equal(agentFor(undefined, 'Cam'), undefined)
  assert.equal(agentFor('build', 'Cam'), 'build')
  state.agents.push({ ...agents[1], name: 'Another' })
  assert.equal(agentFor('build', 'Cam'), undefined)
  assert.throws(() => agentAction('build', query), /unavailable/)
  state.agents = []
  assert.throws(() => agentAction('lead', { revision: 1, action: create }), /unavailable/)
})

test('comment ownership follows stable IDs across renames, including edits via explicit chat', async (t) => {
  const { service, state, project } = setup(t)
  const id = 'ISS-1'
  const { agentAction } = service
  agentAction('build', { revision: 0, action: create })
  const comment = { type: 'comment' as const, id, text: 'A finding' }
  const original = agentAction('build', { revision: 1, action: comment })
  state.agents[1].name = 'Renamed'
  state.agents.push({ ...agents[1], id: 'replacement' })
  const edit = { type: 'editComment' as const, id, index: 1, text: 'Correction' }
  assert.throws(() => agentAction('replacement', { revision: 2, action: edit }), /author/)
  await assert.rejects(service.handle({ project, revision: 2, action: edit }), /author/)
  const corrected = agentAction('build', { revision: 2, action: edit })
  const entry = corrected.board.issues[0].history[1]
  assert.equal(entry.actor, 'Cam')
  assert.equal(entry.actorId, 'build')
  assert.equal(entry.edits?.[0].text, comment.text)
  const request = { ...post, body: 'Edit your comment on ISS-1' }
  const planEdit = plan({ ...edit, text: 'Edited via chat' })
  assert.throws(
    () => managerChanges(original.board, planEdit, request, state.agents, 'Cam'),
    /author/,
  )
  const updated = managerChanges(corrected.board, planEdit, request, state.agents, 'Renamed')
  assert.equal(updated.board.issues[0].history[1].text, 'Edited via chat')
  assert.deepEqual(updated.receipt.issues, [id])
})

test('read-only board chat passes the addressed identity and actual issue history to the isolated turn', async (t) => {
  const { state, service, request, manage } = setup(t)
  service.agentAction('build', { revision: 0, action: create })
  const current = service.agentAction('lead', {
    revision: 1,
    action: { type: 'comment', id: 'ISS-1', text: 'Needs review' },
  })
  state.posts = [{ ...request, body: '@Cam, show me the latest comment on ISS-1' }]
  const result = await service.handle({ ...manage, revision: 2 })
  assert.equal(result.receipt?.body, 'Cam / Builder / Needs review')
  assert.deepEqual(result.board, current.board)
})
