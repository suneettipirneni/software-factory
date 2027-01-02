import { openLibrary } from '../src/workspace/agentProfiles.ts'
import { teamPolicy } from '../shared/teamUsage.ts'
import { staffProject } from '../shared/production/staffing.ts'
import type { Execution } from '../server/production/run.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { briefing, createLoops } from '../server/codex/loop.ts'
import { openStore } from '../server/storage.ts'
import { productionService } from '../server/production/service.ts'
import type { CandidateResult } from '../shared/production/candidates.ts'
import type { ProductionAction } from '../shared/production/contracts.ts'

const skills = {
  'design-principles': 'Keep draft edits.',
  'project-goals': 'Never lose a draft.',
  'empirical-research': 'Check writes after cancellation.',
}
const models = ['first', 'second', 'third', 'fourth']
function setup(t: TestContext, catalogIds = models) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-production-'))
  const project = 'local/' + basename(cwd)
  const db = openStore(cwd, ':memory:')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd })
  git('init', '-q')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    'commit',
    '--allow-empty',
    '-qm',
    'base',
  )
  const workers: Parameters<Execution['compare']>[0][] = []
  const comparisons: ((result: CandidateResult) => void)[] = []
  const service = productionService({
    cwd,
    binary: 'unused',
    storage: db,
    check() {},
    catalog: Object.assign(
      async () => catalogIds.map((id) => ({ id, default: false, efforts: ['medium' as const] })),
      {
        latest: () =>
          catalogIds.map((id) => ({ id, default: false, efforts: ['medium' as const] })),
      },
    ),
    inspect: async () => ({
      type: 'ready',
      plan: 'Regression',
      observation: { command: 'ls', exit: 0 },
    }),
    compare: (options) => {
      workers.push(options)
      return new Promise((resolve) => comparisons.push(resolve))
    },
  })
  t.after(() => {
    service.close()
    db.close()
    rmSync(cwd, { recursive: true, force: true })
  })
  const read = () => db.readProduction(project)!
  function act(action: ProductionAction) {
    service.handle({ project, action, revision: read()?.revision ?? 0 })
    return read()
  }
  act({ type: 'skills', skills })
  return { db, project, comparisons, act, read, service, workers, git }
}

test('A delayed unanimous result cannot launch a build after cancellation and retry', async (t) => {
  const { comparisons, act, read, service } = setup(t)
  const { id } = act({
    type: 'intake',
    title: 'Drafts',
    source: 'Team',
    claim: 'Avoid dropping drafts.',
    principle: skills['design-principles'],
    goal: skills['project-goals'],
    verify: 'node --test',
    models,
  }).tickets[0]
  act({ type: 'research', id, continueBuild: true })
  await tick()
  act({ type: 'cancel', id })
  act({ type: 'retry', id })
  await tick()
  const pending = read()
  assert.equal(comparisons.length, 2)
  const winner: CandidateResult = {
    verdict: 'winner',
    winner: 0,
    unanimous: true,
    rounds: 1,
    evidence: [],
    assessment: 'Fresh',
    patch: 'patch',
  }
  comparisons[0]({ ...winner, assessment: 'Late' })
  await tick()
  assert.equal(service.busy(), true)
  assert.deepEqual(read(), pending)
  comparisons[1](winner)
  await tick()
  assert.equal(service.busy(), false)
  assert.equal(read().tickets[0].phase, 'decision')
  assert.equal(read().tickets[0].research?.assessment, 'Fresh')
  assert.equal(comparisons.length, 2)
})

test('A goal keeps its own decision snapshot across project edits and request replay', (t) => {
  const { db, project, act } = setup(t)
  const loop = createLoops(db, {
    find: () => undefined,
    start() {
      throw Error('No CLI in this test.')
    },
  })
  try {
    const request = {
      action: 'start',
      requestId: crypto.randomUUID(),
      input: {
        title: 'Drafts',
        repo: project,
        instructions: 'Preserve edits',
        checks: ['No lost edits'],
        budget: 1,
        write: false,
      },
    }
    const [saved] = loop.handle(request)
    assert.deepEqual(saved.projectSkills, skills)
    const appended = { ...skills, 'project-goals': skills['project-goals'] + '\nSave within 1s.' }
    act({ type: 'skills', skills: appended })
    assert.deepEqual(db.decisions(project), appended)
    assert.equal(db.decisions('local/elsewhere'), undefined)
    assert.equal(loop.handle(request).length, 1)
    const prompt = briefing(db.goals()[0])
    assert.match(prompt, /Never lose a draft/)
    assert.doesNotMatch(prompt, /Save within 1s/)
  } finally {
    loop.close()
  }
})

test('Weekly review catches up once and counts a recurring failure once per ticket and suite', async (t) => {
  const { db, project, act, read, comparisons, service } = setup(t)
  const due = read().auditDue!
  const command = 'node --test'
  const failure = {
    role: 'reviewer' as const,
    model: 'third',
    candidate: 0 as const,
    round: 1,
    command,
    exitCode: 1,
    output: 'not ok 2 - draft survives a concurrent write\n# fail 1',
  }
  const ids: string[] = []
  for (const [i, verify] of [command, command, 'node --test other.test.cjs'].entries()) {
    const { id } = act({
      type: 'intake',
      title: 'Draft ' + i,
      claim: 'Avoid loss on revision ' + i,
      source: 'Team',
      principle: skills['design-principles'],
      goal: skills['project-goals'],
      verify,
      models,
    }).tickets[0]
    ids.push(id)
    act({ type: 'research', id })
    await tick()
    assert.throws(() => act({ type: 'review' }), /current comparison/)
    comparisons[i]({
      winner: null,
      verdict: 'blocked',
      rounds: 2,
      patch: '',
      assessment: 'A reproduced failure.',
      evidence: [
        { ...failure, command: verify },
        { ...failure, command: verify, round: 2 },
      ],
    })
    await tick()
  }
  const state = read()
  state.auditDue = Date.now() - 1
  state.history.push({
    at: Date.now() - 8 * 86400000,
    id: ids[0],
    message: 'Old return',
    outcome: 'returned',
  })
  db.saveProduction(project, state)
  const report = act({ type: 'read' })
  assert.equal(report.review?.tickets, 3)
  assert.equal(report.review.returned, 0)
  assert.deepEqual(report.review.recurring, [
    {
      name: 'draft survives a concurrent write',
      verify: command,
      count: 2,
      ticketIds: [ids[1], ids[0]],
    },
  ])
  assert.ok(report.auditDue! >= due)
  assert.equal(report.revision, state.revision + 1)
  assert.deepEqual(act({ type: 'read' }), report)
  assert.ok(!service.busy())
  assert.equal(comparisons.length, 3)
})

test('An operator can discard a winning edit after the original guidance has changed', async (t) => {
  const { act, read, comparisons } = setup(t)
  const { id } = act({
    type: 'trial',
    skill: 'design-principles',
    proposed: 'Preserve draft history.',
    reason: 'Repeated loss',
    tasks: [{ task: 'Keep the first draft.', verify: 'node --test' }],
    models,
  }).trials[0]
  await tick()
  assert.throws(() => act({ type: 'discard', id }), /current comparison/)
  comparisons[0]({
    winner: 1,
    verdict: 'winner',
    rounds: 1,
    patch: 'test',
    assessment: 'Preferred',
    evidence: [],
  })
  await tick()
  assert.equal(read().trials[0].phase, 'won')
  const amended = {
    ...skills,
    'design-principles': skills['design-principles'] + '\nKeep a history.',
  }
  act({ type: 'skills', skills: amended })
  assert.throws(() => act({ type: 'adopt', id }), /current skills/)
  const discarded = act({ type: 'discard', id })
  assert.equal(discarded.trials[0].phase, 'discarded')
  assert.deepEqual(discarded.skills, amended)
  assert.throws(() => act({ type: 'discard', id }))
  assert.throws(() => act({ type: 'adopt', id }))
  const review = act({ type: 'review' }).review!
  assert.equal(review.discarded, 1)
  assert.equal(review.adopted, 0)
})

test('A missing Team source cannot be saved as a linked comparison', (t) => {
  const { act, read } = setup(t)
  const before = read()
  assert.throws(
    () =>
      act({
        type: 'intake',
        title: 'Drafts',
        source: 'Team example',
        claim: 'Avoid dropping drafts.',
        principle: skills['design-principles'],
        goal: skills['project-goals'],
        verify: 'node --test',
        models,
        origin: {
          kind: 'team',
          thread: {
            selected: 'example',
            root: 'example',
            channel: 'general',
            messages: [{ id: 'example', body: 'Preserve all drafts.', author: 'You', created: 1 }],
          },
        },
      }),
    /Team thread changed/,
  )
  assert.deepEqual(read(), before)
})

const request = {
  type: 'intake',
  start: 'compare',
  title: 'Drafts',
  claim: 'Keep the user draft after a refresh.',
  source: 'Team',
  goal: skills['project-goals'],
  principle: skills['design-principles'],
  models,
  verify: 'node --test',
} as const
const tied: CandidateResult = {
  verdict: 'tie',
  winner: null,
  patch: '',
  alternatives: ['one', 'two'],
  rounds: 1,
  assessment: 'Both passed',
  evidence: [],
}

test('one request continues on verified prototypes and queues identical builds just once', async (t) => {
  const { act, read, comparisons } = setup(t)
  const { id } = act(request).tickets[0]
  await tick()
  comparisons[0](tied)
  await tick()
  assert.equal(read().tickets[0].phase, 'building')
  comparisons[1]({ ...tied, alternatives: ['same', 'same'] })
  await tick()
  assert.equal(read().tickets[0].result?.verdict, 'tie')
  assert.equal(read().tickets[0].phase, 'queued')
  assert.equal(read().landing.queue[0].patch, 'same')
  const replay = act({ ...request, source: 'Team followup' })
  assert.equal(replay.tickets.length, 1)
  assert.equal(replay.tickets[0].id, id)
  assert.equal(replay.landing.queue.length, 1)
  assert.equal(comparisons.length, 2)
})
test('a different final patch still requires a choice and a measured result cannot receive an answer', async (t) => {
  const { act, read, comparisons } = setup(t)
  const { id } = act({ ...request, start: undefined }).tickets[0]
  assert.equal(comparisons.length, 0)
  act({ type: 'research', id })
  await tick()
  comparisons[0](tied)
  await tick()
  assert.equal(read().tickets[0].phase, 'decision')
  assert.throws(
    () => act({ type: 'answer', id, question: 'Unrelated', answer: 'No' }),
    /no longer open/,
  )
  act({ type: 'build', id })
  await tick()
  comparisons[1](tied)
  await tick()
  assert.equal(read().tickets[0].phase, 'choice')
  assert.equal(read().landing.queue.length, 0)
})

test('steering supersedes only the current run, accepting progress updates and rejecting a stale restart', async (t) => {
  const { db, project, service, read, act, comparisons } = setup(t)
  const initial = act({ ...request, start: undefined })
  initial.tickets[0].conversational = true
  db.saveProduction(project, initial)
  const id = initial.tickets[0].id
  const first = act({ type: 'research', id })
  await tick()
  assert.ok(read().revision > first.revision)
  const update = {
    project,
    revision: first.revision,
    action: { type: 'steer', id, changes: 'Add a boundary case.' },
  }
  service.handle(update)
  await tick()
  assert.equal(comparisons.length, 2)
  const next = read()
  assert.equal(next.tickets[0].clarifications?.[0].answer, 'Add a boundary case.')
  assert.throws(() => service.handle(update), /changed/)
  assert.throws(() => service.handle({ ...update, action: { type: 'cancel', id } }), /changed/)
  comparisons[0](tied)
  await tick()
  assert.deepEqual(read(), next)
  act({ type: 'cancel', id })
  comparisons[1](tied)
  await tick()
  assert.equal(read().tickets[0].phase, 'cancelled')
  assert.equal(read().landing.queue.length, 0)
})

test('interleaved drafts, activity, cancellation and retry stay with their generation', async (t) => {
  const { service, project, read, workers, comparisons, act } = setup(t)
  const first = act(request)
  const a = first.tickets[0].id
  const second = act({ ...request, claim: 'Restore edits after offline use.' })
  const b = second.tickets[0].id
  const ticket = (id: string) => read().tickets.find((t) => t.id === id)!
  await tick()
  assert.throws(() => act(request), /already running/)
  assert.throws(() => act({ type: 'retry', id: a }), /current comparison/)
  assert.throws(
    () => act({ type: 'approve', id: b, commit: second.tickets[0].base }),
    /current comparison/,
  )
  const draft = { patch: 'draft A', feedback: [], requiredCases: [] }
  workers[0].onDraft!(0, draft)
  workers[0].reportFor!(0)('finding', 'First report')
  workers[1].onDraft!(1, { ...draft, patch: 'draft B' })
  workers[1].reportFor!(1)('finding', 'Second report')
  const view = service.handle({ project, action: { type: 'read' } })
  assert.ok('tickets' in view)
  assert.deepEqual(
    view.tickets.map((t) => t.worklog?.at(-1)?.text),
    ['Second report', 'First report'],
  )
  assert.equal(ticket(a).worklog, undefined)
  workers[1].onProgress!('B checkpoint')
  const peer = ticket(b)
  assert.equal(peer.drafts?.copies[1]?.patch, 'draft B')
  service.handle({ project, revision: first.revision, action: { type: 'cancel', id: a } })
  assert.equal(ticket(a).worklog?.at(-1)?.text, 'First report')
  act({ type: 'retry', id: a })
  await tick()
  assert.deepEqual(ticket(b), peer)
  assert.equal(workers[2].drafts?.[0]?.patch, 'draft A')
  assert.throws(() => workers[0].onDraft!(0, draft))
  assert.throws(
    () => service.handle({ project, revision: second.revision, action: { type: 'cancel', id: a } }),
    /changed/,
  )
  comparisons[0](tied)
  comparisons[1](tied)
  await tick()
  assert.equal(ticket(b).phase, 'building')
  assert.equal(ticket(a).phase, 'researching')
  const frozen = ticket(a)
  comparisons[3]({ ...tied, alternatives: ['B', 'B'] })
  await tick()
  assert.deepEqual(ticket(a), frozen)
  assert.equal(service.busy(), true)
  assert.throws(() => act({ type: 'prepare' }), /current comparison/)
  comparisons[2](tied)
  await tick()
  assert.equal(ticket(a).phase, 'decision')
  assert.equal(read().history.filter((h) => h.message === 'B checkpoint' && h.id === b).length, 1)
  assert.deepEqual(
    read().landing.queue.map((c) => c.id),
    [b],
  )
  assert.equal(service.busy(), false)
})

test('HEAD drift fails only the old base and closing aborts every remaining owner', async (t) => {
  const { git, act, read, workers, comparisons, service } = setup(t)
  const a = act(request).tickets[0]
  await tick()
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    'commit',
    '--allow-empty',
    '-qm',
    'new base',
  )
  const b = act({ ...request, claim: 'Restore edits after offline use.' }).tickets[0]
  await tick()
  comparisons[0](tied)
  await tick()
  assert.match(read().tickets[1].error!, /HEAD changed/)
  assert.equal(read().tickets[0].id, b.id)
  assert.equal(read().tickets[0].phase, 'researching')
  act({ type: 'retry', id: a.id })
  await tick()
  service.close()
  const stopped = read()
  assert.ok(workers.slice(1).every((w) => w.signal?.aborted))
  comparisons[1](tied)
  comparisons[2](tied)
  await tick()
  assert.deepEqual(read(), stopped)
})

test('three builds finishing out of order append once and a failed checkpoint rolls back only its owner', async (t) => {
  const { act, read, comparisons, service, db } = setup(t)
  const ids = ['first', 'second', 'third'].map(
    (name) => act({ ...request, claim: 'Restore the ' + name + ' draft.' }).tickets[0].id,
  )
  await tick()
  assert.equal(service.activeCount(), 3)
  for (const i of [1, 2, 0]) {
    comparisons[i](tied)
    await tick()
  }
  assert.ok(read().tickets.every((ticket) => ticket.phase === 'building'))
  const finish = async (slot: number, patch: string) => {
    comparisons[slot]({ ...tied, alternatives: [patch, patch] })
    await tick()
  }
  await finish(4, 'third')
  const frozen = read()
  const save = db.saveProduction
  db.saveProduction = (project, state) => {
    if (state.landing.queue.length === 2) throw Error('Checkpoint failed')
    save(project, state)
  }
  await finish(3, 'second')
  db.saveProduction = save
  assert.equal(read().tickets[1].phase, 'failed')
  assert.deepEqual(read().landing, frozen.landing)
  assert.equal(service.activeCount(), 1)
  await finish(5, 'first')
  const done = read()
  assert.deepEqual(
    done.landing.queue.map((c) => [c.id, c.patch]),
    [
      [ids[2], 'third'],
      [ids[0], 'first'],
    ],
  )
  assert.deepEqual(done.tickets[0], frozen.tickets[0])
  assert.deepEqual(done.history.slice(-frozen.history.length), frozen.history)
  assert.equal(service.busy(), false)
})

for (const type of ['retry', 'answer'] as const)
  test(type + ' accepts only unrelated checkpoints and rejects stale replay', async (t) => {
    const { act, read, db, project, service, workers } = setup(t)
    const state = act({ ...request, start: undefined })
    const item = state.tickets[0]
    item.phase = type === 'retry' ? 'failed' : 'decision'
    item.skills = skills
    item.error = 'Which format?'
    item.conversational = true
    db.saveProduction(project, state)
    const peer = act({ ...request, claim: 'Retain changes on disconnect.' })
    await tick()
    const command = {
      project,
      revision: peer.revision,
      action:
        type === 'retry'
          ? { type, id: item.id }
          : { type, id: item.id, question: item.error, answer: 'Use plain text.' },
    }
    workers[0].onProgress!('peer progress')
    const frozen = read().tickets[0]
    if (type === 'answer')
      assert.throws(
        () =>
          service.handle({ ...command, action: { ...command.action, question: 'Old question?' } }),
        /no longer open/,
      )
    service.handle(command)
    assert.throws(() => service.handle(command), /changed/)
    await tick()
    assert.equal(workers.length, 2)
    assert.deepEqual(read().tickets[0], frozen)
    assert.equal(read().tickets[1].phase, 'researching')
    if (type === 'answer') assert.equal(read().tickets[1].clarifications?.length, 1)
  })

test('discarded goal cannot be retried over a new active or queued copy of its claim', async (t) => {
  const { act, read, comparisons, workers } = setup(t)
  const original = act(request).tickets[0]
  async function finish(offset: number) {
    await tick()
    comparisons[offset](tied)
    await tick()
    comparisons[offset + 1]({ ...tied, alternatives: ['same', 'same'] })
    await tick()
  }
  await finish(0)
  act({ type: 'cancelLanding' })
  act({ type: 'cancelLanding' })
  assert.equal(read().tickets[0].phase, 'returned')
  act(request)
  const reject = () => {
    const before = read()
    assert.throws(() => act({ type: 'retry', id: original.id }), /active comparison/)
    assert.deepEqual(read(), before)
  }
  reject()
  await finish(2)
  reject()
  assert.equal(workers.length, 4)
  assert.equal(read().landing.queue.length, 1)
})

test('steering cannot drop the assigned backend engineer even when a different specialty scores higher', async (t) => {
  const { act, read, project, db, workers } = setup(t)
  const library = openLibrary()
  db.save({ key: 'library', value: library })
  const agents = db.profiles()
  const state = act({ ...request, start: undefined })
  const item = state.tickets[0]
  const changes = 'Add mobile and frontend tests.'
  const assigned = staffProject(agents, changes, [], undefined, undefined, 'build-api')
  const other = staffProject(agents, changes, [])
  assert.notEqual(other.builders[0].id, 'build-api')
  item.boardIssue = 'ISS-1'
  item.conversational = true
  item.boardSnapshot = { title: item.title, description: item.claim, assignee: 'build-api' }
  item.crew = assigned
  db.saveProduction(project, state)
  act({ type: 'research', id: item.id })
  await tick()
  const before = read()
  const steer = { type: 'steer', id: item.id, changes } as const
  assert.throws(() => act({ ...steer, crew: other }), /assigned teammate/)
  assert.deepEqual(read(), before)
  assert.equal(workers.length, 1)
  act({ ...steer, crew: assigned })
  await tick()
  assert.equal(workers.length, 2)
  assert.equal(read().tickets[0].crew?.builders[0].id, 'build-api')
})

test('Desktop restores only its own pauses and fences delayed results and stale controls', async (t) => {
  const { service, project, comparisons, act, read, git } = setup(t)
  function begin(title: string) {
    const { id } = act({
      type: 'intake',
      title,
      source: 'Team',
      claim: 'Keep ' + title,
      principle: skills['design-principles'],
      goal: skills['project-goals'],
      verify: 'node --test',
      models,
    }).tickets[0]
    act({ type: 'research', id, continueBuild: true })
    return id
  }
  const manual = begin('Drafts')
  const automatic = begin('Changes')
  await tick()
  act({ type: 'pause', id: manual })
  const revision = read().revision
  service.pauseForShutdown()
  service.pauseForShutdown()
  const ticket = (id: string) => read().tickets.find((x) => x.id === id)!
  assert.equal(ticket(manual).pauseReason, 'manual')
  assert.equal(ticket(automatic).pauseReason, 'shutdown')
  assert.equal(service.activeCount(), 0)
  service.resumeAfterShutdown()
  service.resumeAfterShutdown()
  await tick()
  assert.equal(service.activeCount(), 1)
  assert.equal(ticket(manual).phase, 'paused')
  assert.equal(ticket(automatic).phase, 'researching')
  assert.equal(comparisons.length, 3)
  assert.throws(
    () => service.handle({ project, revision, action: { type: 'pause', id: automatic } }),
    /changed/,
  )
  const winner: CandidateResult = {
    verdict: 'winner',
    winner: 0,
    unanimous: true,
    rounds: 1,
    evidence: [],
    assessment: 'Verified',
    patch: 'patch',
  }
  comparisons[1](winner)
  await tick()
  assert.equal(ticket(automatic).phase, 'researching')
  comparisons[2](winner)
  await tick()
  assert.equal(ticket(automatic).phase, 'building')
  service.pauseForShutdown()
  service.resumeAfterShutdown()
  await tick()
  assert.equal(ticket(automatic).phase, 'building')
  assert.throws(() => act({ type: 'retry', id: manual }))
  act({ type: 'resume', id: manual })
  await tick()
  assert.equal(service.activeCount(), 2)
  service.pauseForShutdown()
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    'commit',
    '--allow-empty',
    '-qm',
    'new',
  )
  service.resumeAfterShutdown()
  assert.equal(service.activeCount(), 0)
  assert.equal(ticket(automatic).phase, 'paused')
  assert.match(ticket(automatic).error ?? '', /changed/)
  act({ type: 'cancel', id: manual })
  assert.equal(ticket(manual).phase, 'cancelled')
})

test('future assignments can change over worker checkpoints without changing a running crew or overwriting newer preferences', async (t) => {
  const { db, service, project, act, workers, comparisons, read } = setup(t)
  const agents = openLibrary()
  const crew = staffProject(agents, 'Build a web app', [])
  const item = act({ ...request, start: undefined })
  item.tickets[0].crew = crew
  db.saveProduction(project, item)
  const id = item.tickets[0].id
  const initial = act({ type: 'research', id })
  await tick()
  const member = crew.builders[0].id
  const change = {
    project,
    revision: initial.revision,
    action: { type: 'staff', id: member, mode: 'exclude' },
  }
  assert.ok(read().revision > initial.revision)
  service.handle(change)
  assert.deepEqual(read().staffing?.excluded, [member])
  assert.deepEqual(read().tickets[0].crew, crew)
  workers[0].onDraft!(0, { patch: 'retained draft', feedback: [], requiredCases: [] })
  assert.throws(
    () => service.handle({ ...change, action: { ...change.action, mode: 'include' } }),
    /changed/,
  )
  assert.equal(workers.length, 1)
  assert.ok(
    !staffProject(agents, 'Build a web app', [], read().staffing).builders.some(
      (p) => p.id === member,
    ),
  )
  comparisons[0](tied)
  await tick()
  assert.deepEqual(read().tickets[0].crew, crew)
  assert.deepEqual(read().staffing?.excluded, [member])
  assert.equal(read().tickets[0].phase, 'decision')
})

test('a cold catalog cannot admit stale Frontier seats for an Everyday team', (t) => {
  const { db, act, read } = setup(t, [])
  db.save({ key: 'library', value: openLibrary() })
  const crew = staffProject(db.profiles(), 'UI design', [])
  const stale = ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-terra', 'gpt-6-luna']
  assert.throws(() => act({ ...request, start: undefined, models: stale, crew }), /Everyday models/)
  assert.equal(read().tickets.length, 0)
})

test('team usage persists separately and validates projected seats against the current roster', (t) => {
  const ids = ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-terra', 'gpt-6-luna', 'gpt-5-luna']
  const { db, act } = setup(t, ids)
  const library = openLibrary()
  db.save({ key: 'library', value: library })
  assert.equal(db.teamUsage(), 'Everyday')
  const catalog = ids.map((id) => ({ id, default: false, efforts: ['medium' as const] }))
  const roster = () =>
    staffProject(db.profiles().map(teamPolicy(catalog, db.teamUsage()).assign), 'UI design', [])
  const crew = roster()
  db.save({ key: 'teamUsage', value: 'Light' })
  assert.equal(db.snapshot().teamUsage, 'Light')
  const intake = { ...request, start: undefined, models: ids.slice(1), crew }
  assert.throws(() => act(intake), /assignment changed/)
  db.save({ key: 'teamUsage', value: 'Everyday' })
  // A current roster alone must not admit an older Frontier ballot.
  assert.throws(() => act({ ...intake, models: ids.slice(0, 4) }), /Everyday models/)
  const ticket = act(intake).tickets[0]
  assert.equal(ticket.crew?.builders[0].model, 'gpt-6-sol')
  assert.deepEqual(ticket.models, ids.slice(1))
  db.save({ key: 'teamUsage', value: 'Frontier' })
  assert.equal(roster().builders[0].model, 'gpt-6-astra')
  assert.equal(ticket.crew?.builders[0].model, 'gpt-6-sol')
  assert.ok(db.profiles().every((p) => !p.model))
})

test('reassigning a paused goal keeps its pause and changes only its next workers', async (t) => {
  const { act, read, project, db, workers } = setup(t)
  db.save({ key: 'library', value: openLibrary() })
  const rows = db.profiles()
  const state = act({ ...request, start: undefined })
  const item = state.tickets[0]
  item.conversational = true
  item.crew = staffProject(rows, 'A backend API', [])
  db.saveProduction(project, state)
  const id = item.id
  act({ type: 'research', id })
  await tick()
  act({ type: 'pause', id })
  const before = read().tickets[0]
  const crew = staffProject(rows, 'An iPhone app', [])
  const change = { type: 'staffGoal', id, crew, request: 'Bring in more specialists' } as const
  assert.throws(() => act({ ...change, request: 'Deploy this' }))
  act(change)
  await tick()
  const after = read().tickets[0]
  assert.equal(after.phase, 'paused')
  assert.equal(after.pauseReason, 'manual')
  assert.equal(after.startRevision, before.startRevision)
  assert.equal(after.teamUpdate?.request, change.request)
  assert.deepEqual(after.crew, crew)
  assert.equal(workers.length, 1)
  act({ type: 'resume', id })
  await tick()
  assert.equal(workers.length, 2)
  assert.deepEqual(read().tickets[0].crew, crew)
})

test('a ninth answer and later steering stay on the same goal without reopening stale questions', async (t) => {
  const { db, project, act, read, workers, comparisons } = setup(t)
  const state = act({ ...request, start: undefined })
  const ticket = state.tickets[0]
  const question = 'What happens after closing?'
  const earlier = Array.from({ length: 8 }, (_, i) => ({
    question: 'Requested changes',
    answer: 'Keep item ' + i,
  }))
  Object.assign(ticket, {
    conversational: true,
    phase: 'decision',
    error: question,
    skills,
    clarifications: earlier,
  })
  db.saveProduction(project, state)
  const id = ticket.id
  const answer = 'Reopen the last draft.'
  assert.throws(
    () => act({ type: 'answer', id, question: 'Earlier question', answer }),
    /no longer open/,
  )
  act({ type: 'answer', id, question, answer })
  await tick()
  assert.deepEqual(read().tickets[0].clarifications, [...earlier, { question, answer }])
  assert.match(workers[0].task, /Reopen the last draft/)
  const changes = 'Also keep the scroll position.'
  act({ type: 'steer', id, changes })
  await tick()
  assert.equal(workers.length, 2)
  assert.match(workers[1].task, /Keep item 0/)
  assert.match(workers[1].task, /Also keep the scroll position/)
  comparisons[0](tied)
  await tick()
  assert.equal(read().tickets.length, 1)
  assert.equal(read().tickets[0].id, id)
  assert.deepEqual(read().tickets[0].clarifications, [
    ...earlier,
    { question, answer },
    { question: 'Requested changes', answer: changes },
  ])
  act({ type: 'cancel', id })
  comparisons[1](tied)
  await tick()
  assert.equal(read().tickets[0].phase, 'cancelled')
})

test('browser returns are attributed to the active worker without persisting pixels or counting background previews', async (t) => {
  const { act, read, project, db, workers, service } = setup(t)
  db.save({ key: 'library', value: openLibrary() })
  const state = act({ ...request, start: undefined })
  const ticket = state.tickets[0]
  ticket.conversational = true
  ticket.crew = staffProject(db.profiles(), 'Design the editor', [])
  db.saveProduction(project, state)
  const id = ticket.id
  act({ type: 'research', id })
  await tick()
  const worker = workers[0]
  worker.onStage!('building', [0, 1])
  worker.reportFor!(0)('action', 'Opened draft')
  const run = crypto.randomUUID()
  const frame = { image: 'firstScreen', width: 320, height: 800, actions: [] }
  const screens = () => {
    const view = service.handle({ project, action: { type: 'read' } })
    assert.ok('tickets' in view)
    return view.tickets[0].screens ?? []
  }
  worker.preview!(0, run, 0, frame)
  assert.equal(screens().length, 0)
  worker.preview!(0, run, 0, frame, true)
  const [shot] = screens()
  assert.equal(shot?.viewed?.agent, worker.personFor!(0)?.id)
  worker.preview!(0, run, 0, undefined)
  assert.equal(service.browser({ project, id, run: shot.run }).image, 'firstScreen')
  assert.doesNotMatch(JSON.stringify(read()), /firstScreen|screens"/)
  act({ type: 'cancel', id })
})
