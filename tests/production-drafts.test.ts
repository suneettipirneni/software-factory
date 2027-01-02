import { discussedFinding, interruptedObservations } from '../server/production/reviewRecovery.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { openStore } from '../server/storage.ts'
import type { CandidateResult, TrialDraft } from '../shared/production/candidates.ts'
import type { ProductionState, Ticket, TicketDrafts } from '../shared/production/contracts.ts'
import { createLanding } from '../server/production/lander.ts'
import { eligibleForApproval } from '../server/production/approval.ts'
import { dispatch, draftScope, queue } from '../server/production/operations.ts'
import { execute, interrupt, type Execution } from '../server/production/run.ts'

const base = 'a'.repeat(40)
const cwd = tmpdir()
const copy: TrialDraft = {
  patch: 'unfinished change',
  requiredCases: ['reject a stale edit'],
  feedback: ['Preserve the original.'],
}
function winner(patch: string): CandidateResult {
  return { patch, verdict: 'winner', winner: 0, assessment: 'Checked', rounds: 1, evidence: [] }
}
function fixture(mode: TicketDrafts['mode'] = 'split') {
  const skills = {
    'project-goals': 'Protect existing work.',
    'design-principles': 'Keep changes isolated.',
    'empirical-research': 'Check the result in a fresh copy.',
  }
  const ticket: Ticket = {
    id: crypto.randomUUID(),
    base,
    skills: { ...skills },
    title: 'Recover unfinished work',
    claim: 'Resume a prior draft',
    source: 'Team',
    sources: ['Team'],
    goal: skills['project-goals'],
    principle: skills['design-principles'],
    verify: 'node --test',
    models: ['first', 'second', 'third', 'fourth'],
    phase: mode === 'research' ? 'researching' : 'building',
    ...(mode === 'split'
      ? {
          research: winner('prototype'),
          plan: 'Check both changes',
          observation: { command: 'git status', exit: 0 },
        }
      : {}),
  }
  const state: ProductionState = {
    tickets: [ticket],
    revision: 1,
    trials: [],
    landing: createLanding(),
    skills,
    history: [],
  }
  return { ticket, state }
}
function execution(compare: Execution['compare']): Execution {
  return {
    cwd,
    binary: 'unused',
    check() {},
    progress() {},
    signal: new AbortController().signal,
    inspect: async () => ({
      type: 'ready',
      plan: 'Fresh baseline',
      observation: { command: 'git status', exit: 0 },
    }),
    compare,
  }
}
function retry(state: ProductionState, head = base) {
  return dispatch(state, { type: 'retry', id: state.tickets[0].id }, cwd, () => head)!
}
function reload(state: ProductionState): ProductionState {
  return JSON.parse(JSON.stringify(state))
}

test('interrupted split restores one private slot after reopening SQLite and only queues the fresh result', async (t) => {
  const { ticket, state } = fixture()
  const folder = mkdtempSync(join(tmpdir(), 'ticket-drafts-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const db = join(folder, 'state.sqlite')
  function journal<T>(action: (store: ReturnType<typeof openStore>) => T) {
    const store = openStore(folder, db)
    try {
      return action(store)
    } finally {
      store.close()
    }
  }
  let late: Parameters<Execution['compare']>[0]['onDraft']
  const run = execution(async (options) => {
    late = options.onDraft
    const draft = structuredClone(copy)
    options.onDraft!(1, draft)
    draft.feedback.length = 0
    assert.deepEqual(ticket.drafts?.copies[1], copy)
    throw Error('Lost connection')
  })
  run.changed = () => {
    journal((store) => store.saveProduction('local/project', state))
  }
  await assert.rejects(execute(state, { kind: 'split', item: ticket }, run), /Lost connection/)
  assert.throws(() => late!(0, copy), /Superseded/)
  const saved = journal((store) => store.readProduction('local/project'))
  assert.ok(saved)
  const stopped = saved.tickets[0]
  interrupt(saved, stopped, 'fail', 'Service restarted')
  assert.throws(() => queue(saved, stopped, copy.patch), /reviewed/)
  assert.equal(eligibleForApproval(saved, stopped), false)
  assert.equal(saved.landing.queue.length, 0)
  const assignment = retry(saved)
  assert.equal(assignment.kind, 'split')
  await execute(
    saved,
    assignment,
    execution(async (options) => {
      assert.deepEqual(options.drafts, [undefined, copy])
      assert.equal(stopped.result, undefined)
      options.drafts![1]!.requiredCases.length = 0
      assert.deepEqual(stopped.drafts?.copies[1]?.requiredCases, copy.requiredCases)
      options.onDraft!(0, { ...copy, patch: 'second draft' })
      assert.equal(stopped.drafts?.copies[1]?.patch, copy.patch)
      return winner('freshly reviewed result')
    }),
  )
  assert.equal(stopped.drafts, undefined)
  assert.equal(stopped.phase, 'queued')
  assert.deepEqual(
    saved.landing.queue.map((c) => c.patch),
    ['freshly reviewed result'],
  )
})

test('a cancelled prototype requires another baseline and comparison and cannot seed the later split', async () => {
  const { ticket, state } = fixture('research')
  const stop = new AbortController()
  const run = execution(async (options) => {
    options.onDraft!(0, copy)
    stop.abort()
    options.onDraft!(1, copy)
    throw Error('late draft accepted')
  })
  run.signal = stop.signal
  await assert.rejects(execute(state, { kind: 'research', item: ticket }, run), {
    name: 'AbortError',
  })
  interrupt(state, ticket, 'cancel', 'Stopped')
  const restored = reload(state)
  const assignment = retry(restored)
  assert.equal(assignment.kind, 'research')
  const recovering = execution(async (options) => {
    assert.deepEqual(options.drafts, [copy, undefined])
    assert.match(options.task, /Fresh baseline/)
    return winner('fresh prototype')
  })
  await execute(restored, assignment, recovering)
  const current = restored.tickets[0]
  assert.equal(current.phase, 'decision')
  assert.equal(current.drafts, undefined)
  const split = dispatch(restored, { type: 'build', id: current.id }, cwd, () => base)!
  await execute(
    restored,
    split,
    execution(async (options) => {
      assert.equal(options.drafts, undefined)
      return winner('new implementation')
    }),
  )
  assert.equal(restored.landing.queue[0].patch, 'new implementation')
})

test('stale commit, decisions, brief, replay obligations and assignment identities invalidate checkpoints', async () => {
  const { ticket, state } = fixture()
  await assert.rejects(
    execute(
      state,
      { kind: 'split', item: ticket },
      execution(async (options) => {
        options.onDraft!(0, copy)
        throw Error('Stopped')
      }),
    ),
    /Stopped/,
  )
  interrupt(state, ticket, 'fail', 'Stopped')
  const stale = reload(state)
  assert.equal(retry(stale, 'b'.repeat(40)).kind, 'research')
  assert.equal(stale.tickets[0].drafts, undefined)
  const changed = reload(state)
  changed.skills['empirical-research'] += '\nCheck a second client.'
  assert.equal(retry(changed).kind, 'research')
  assert.equal(changed.tickets[0].drafts, undefined)
  for (const mutate of [
    (item: Ticket) => {
      item.claim = 'An unrelated brief'
    },
    (item: Ticket) => {
      item.clarifications = [{ question: 'Which format?', answer: 'Markdown' }]
    },
    (item: Ticket) => {
      item.models[0] = 'other'
    },
    (item: Ticket) => {
      item.drafts!.mode = 'research'
    },
    (item: Ticket) => {
      item.drafts!.copies[0]!.requiredCases = []
    },
    (item: Ticket) => {
      item.localApiRequired = true
    },
  ]) {
    const fresh = reload(state)
    mutate(fresh.tickets[0])
    retry(fresh)
    assert.equal(fresh.tickets[0].drafts, undefined)
  }
})

test('a repair retry keeps the selected baseline, named cases and prior browser rechecks until fresh evidence exists', async () => {
  const { ticket, state } = fixture()
  const repair = {
    target: 0 as const,
    seed: 'selected candidate',
    finding: 'Save lost work.',
    requiredCases: ['original failure'],
    rechecks: [{ summary: 'Save lost work.', narrow: true }],
    failedChecks: ['prior observation'],
  }
  const copies: TicketDrafts['copies'] = [copy, undefined]
  ticket.drafts = {
    mode: 'split',
    base,
    repair,
    copies,
    scope: draftScope(ticket, 'split', repair, copies),
  }
  interrupt(state, ticket, 'fail', 'Interrupted repair')
  const stale = reload(state)
  const switched = reload(state)
  switched.tickets[0].drafts!.repair!.target = 1
  retry(switched)
  assert.equal(switched.tickets[0].drafts, undefined)
  stale.tickets[0].drafts!.repair!.rechecks = []
  retry(stale)
  assert.equal(stale.tickets[0].drafts, undefined)
  const recovered = reload(state)
  await execute(
    recovered,
    retry(recovered),
    execution(async (options) => {
      assert.deepEqual(options.drafts, [copy, undefined])
      assert.deepEqual(options.requiredCases, repair.requiredCases)
      assert.equal(options.repairTarget, 0)
      assert.equal(options.seed, repair.seed)
      assert.match(options.task, /Save lost work/)
      return { ...winner(''), verdict: 'blocked', winner: null, assessment: 'Still blocked' }
    }),
  )
  assert.deepEqual(recovered.tickets[0].drafts?.repair, repair)
  assert.equal(recovered.tickets[0].phase, 'failed')
  assert.equal(recovered.landing.queue.length, 0)
})

test('legacy correction resumes the selected builder only on an exact review match, with both drafts retained', async () => {
  for (const mismatch of ['none', 'seed', 'finding', 'candidate', 'stage', 'tie', 'newer']) {
    const { ticket, state } = fixture()
    const repair = {
      seed: 'chosen',
      finding: 'Discard is stale',
      requiredCases: ['discard'],
      rechecks: [],
      failedChecks: [],
    }
    const copies: TicketDrafts['copies'] = [copy, { ...copy, patch: 'selected work in progress' }]
    ticket.drafts = {
      mode: 'split',
      base,
      repair,
      copies,
      scope: draftScope(ticket, 'split', repair, copies),
    }
    ticket.attempts = [
      {
        stage: mismatch === 'stage' ? 'research' : 'Acceptance review',
        candidate: mismatch === 'candidate' ? 0 : 1,
        error: mismatch === 'finding' ? 'Old issue' : repair.finding,
        result: {
          ...winner(mismatch === 'seed' ? 'stale' : repair.seed),
          winner: 1,
          verdict: mismatch === 'tie' ? 'tie' : 'winner',
        },
      },
    ]
    if (mismatch === 'newer') ticket.attempts.push({ stage: 'Revalidation', error: 'changed' })
    interrupt(state, ticket, 'fail', 'Interrupted')
    const recovered = reload(state)
    const target = mismatch === 'none' ? 1 : undefined
    let ran = false
    await execute(
      recovered,
      retry(recovered),
      execution(async (options) => {
        ran = true
        assert.equal(options.repairTarget, target, mismatch)
        assert.deepEqual(options.drafts, copies)
        assert.deepEqual(options.requiredCases, ['discard'])
        options.onDraft!(1, { ...copy, patch: 'rechecked' })
        return { ...winner(''), verdict: 'blocked', winner: null, assessment: 'No approval' }
      }),
    )
    assert.ok(ran)
    const saved = recovered.tickets[0].drafts!
    assert.equal(saved.repair?.target, target)
    assert.equal(saved.scope, draftScope(recovered.tickets[0], 'split', saved.repair, saved.copies))
    assert.equal(saved.copies[1]?.patch, 'rechecked')
    assert.equal(recovered.landing.queue.length, 0)
  }
})

test('blocked QA restores only the exact unanimously tested submission, never its proof', () => {
  for (const scenario of [
    'valid',
    'edited',
    'missing proof',
    'disagreement',
    'different candidate',
  ]) {
    const { ticket, state } = fixture()
    ticket.phase = 'failed'
    const copies: TicketDrafts['copies'] = [
      { ...copy, feedback: [], patch: scenario === 'edited' ? 'edited' : copy.patch },
      undefined,
    ]
    ticket.drafts = {
      mode: 'split',
      base,
      copies,
      scope: draftScope(ticket, 'split', undefined, copies),
    }
    ticket.acceptance = {
      ready: false,
      blocked: true,
      candidate: scenario === 'different candidate' ? 1 : 0,
      summary: 'Preview unavailable',
    }
    ticket.result = {
      ...winner(copy.patch),
      unanimous: scenario !== 'disagreement',
      evidence: ticket.models
        .map((model, i) => ({
          model,
          role: i === 0 ? ('builder' as const) : ('reviewer' as const),
          round: 1,
          candidate: 0 as const,
          command: (i === 0 ? '' : 'cd A && ') + ticket.verify,
          exitCode: 0,
          output: '✔ draft (2ms)\nℹ pass 1',
        }))
        .filter((_, i) => i !== 1),
    }
    if (scenario === 'missing proof') ticket.result.evidence.pop()
    assert.equal(retry(state).kind, 'split')
    assert.equal(
      ticket.drafts?.copies[0]?.submitted,
      scenario === 'valid' ? true : undefined,
      scenario,
    )
    assert.equal(ticket.drafts?.repair?.target, scenario === 'valid' ? 0 : undefined)
    assert.equal(ticket.result, undefined)
    assert.equal(ticket.acceptance, undefined)
    if (scenario === 'valid') assert.equal(ticket.attempts?.at(-1)?.result?.patch, copy.patch)
  }
})

test('interrupted review routes recent public observations only to the same assigned draft', () => {
  const { ticket } = fixture()
  ticket.crew = {
    builders: [{ id: 'builder' }],
    reviewers: [{ id: 'reviewer' }],
    quality: { id: 'qa' },
  } as Ticket['crew']
  ticket.attempts = [{ stage: 'split', error: 'Preview offline' }]
  const drafts: TicketDrafts = {
    mode: 'split',
    base,
    scope: '',
    copies: [copy, undefined],
    repair: {
      seed: copy.patch,
      target: 0,
      finding: '',
      requiredCases: [],
      rechecks: [],
      failedChecks: [],
    },
  }
  const row = {
    stage: 'Build' as const,
    seq: 1,
    at: 1,
    name: 'Name',
    role: 'Builder',
    agent: 'builder',
    text: 'Tests passed',
    kind: 'passed' as const,
  }
  ticket.worklog = [
    { ...row, kind: 'finding', text: 'old' },
    row,
    { ...row, kind: 'started', agent: 'reviewer' },
    { ...row, kind: 'finding', agent: 'reviewer', text: 'focus moved' },
    { ...row, kind: 'reply', agent: 'qa', text: 'recheck focus' },
    { ...row, kind: 'finding', agent: 'another', text: 'unrelated' },
  ]
  assert.deepEqual(interruptedObservations(ticket, drafts), ['recheck focus', 'focus moved'])
  assert.equal(discussedFinding(ticket, drafts), undefined)
  ticket.worklog[3].seq = 42
  ticket.worklog[4].replyTo = 42
  assert.equal(discussedFinding(ticket, drafts), 'focus moved')
  drafts.copies[0] = { ...copy, submitted: true, patch: 'new submission' }
  assert.equal(discussedFinding(ticket, drafts), 'focus moved')
  drafts.copies[0] = { ...copy, patch: 'other' }
  assert.deepEqual(interruptedObservations(ticket, drafts), [])
  drafts.copies[0] = copy
  ticket.worklog.push({ ...row, kind: 'started' })
  assert.deepEqual(interruptedObservations(ticket, drafts), [])
})

test('an interrupted single-copy ballot preserves recheck mode unless repair feedback is pending', () => {
  for (const feedback of [[], ['fix the draft']]) {
    const { ticket, state } = fixture()
    ticket.phase = 'failed'
    const repair = {
      seed: 'prior',
      target: 0 as const,
      finding: 'focus',
      requiredCases: [],
      rechecks: [],
      failedChecks: [],
    }
    const copies: TicketDrafts['copies'] = [{ ...copy, feedback }, undefined]
    ticket.drafts = {
      mode: 'split',
      base,
      copies,
      repair,
      scope: draftScope(ticket, 'split', repair, copies),
    }
    ticket.attempts = [
      {
        stage: 'split',
        error: 'preview missing',
        result: {
          patch: '',
          verdict: 'blocked',
          winner: null,
          assessment: 'blocked',
          rounds: 1,
          evidence: [
            {
              role: 'builder',
              model: 'first',
              candidate: 0,
              round: 1,
              command: ticket.verify,
              exitCode: 0,
              output: 'one pass',
            },
          ],
        },
      },
    ]
    retry(state)
    assert.equal(ticket.drafts?.copies[0]?.submitted, feedback.length ? undefined : true)
    assert.equal(ticket.result, undefined)
  }
})

test('delivery review keeps operator scope and regression checks separate from engineering suggestions', async () => {
  const { ticket, state } = fixture()
  ticket.conversational = true
  ticket.plan = 'Exploratory restart on a private server.'
  ticket.clarifications = [{ question: 'Scope', answer: 'Preserve an interrupted edit.' }]
  ticket.attempts = [{ stage: 'Product review', error: 'Draft vanished on save.' }]
  await execute(
    state,
    { kind: 'split', item: ticket },
    execution(async (options) => {
      assert.match(options.task, /Exploratory restart/)
      assert.doesNotMatch(options.reviewBrief!, /Exploratory restart/)
      for (const expected of [
        ticket.claim,
        ticket.verify,
        'Preserve an interrupted edit.',
        'Draft vanished on save.',
      ])
        assert.ok(options.reviewBrief?.includes(expected))
      return { ...winner(''), verdict: 'blocked', winner: null, assessment: 'No decision' }
    }),
  )
})
