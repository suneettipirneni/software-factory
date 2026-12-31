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
function setup(t: TestContext) {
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
  const comparisons: ((result: CandidateResult) => void)[] = []
  const service = productionService({
    cwd,
    binary: 'unused',
    storage: db,
    check() {},
    catalog: async () => models.map((id) => ({ id, default: false, efforts: ['medium'] })),
    inspect: async () => ({
      type: 'ready',
      plan: 'Regression',
      observation: { command: 'ls', exit: 0 },
    }),
    compare: () => new Promise((resolve) => comparisons.push(resolve)),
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
  return { db, project, comparisons, act, read, service }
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
