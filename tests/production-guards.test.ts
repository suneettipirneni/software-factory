import { shellCommand, mutationCoverage, suiteVerdict } from '../server/production/evidence.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkBrief,
  moveTicket,
  moveTrial,
  oneRule,
  trialWon,
} from '../shared/production/workflow.ts'
import {
  productionRequest,
  verification,
  type Trial,
  type Ticket,
} from '../shared/production/contracts.ts'
import { candidateTransition } from '../shared/production/candidates.ts'
import { assessLead } from '../server/production/lead.ts'
import { dispatch } from '../server/production/operations.ts'
import { createLanding } from '../server/production/lander.ts'
import type { CandidateResult } from '../shared/production/candidates.ts'

const skills = {
  'design-principles': 'Preserve user edits.',
  'project-goals': 'Avoid lost updates.',
  'empirical-research': 'Test concurrent revisions.',
}
const models = ['first', 'second', 'third', 'fourth']
const intake = {
  type: 'intake',
  title: 'Protect drafts',
  claim: 'Persist concurrent changes',
  source: 'Team',
  goal: skills['project-goals'],
  principle: skills['design-principles'],
  verify: 'node --test',
  models,
} as const
const head = () => 'a'.repeat(40)
function ticket(): Ticket {
  return {
    ...intake,
    id: crypto.randomUUID(),
    phase: 'backlog',
    base: head(),
    sources: [intake.source],
  }
}
function trial(): Trial {
  return {
    id: crypto.randomUUID(),
    skill: 'project-goals',
    skills,
    reason: 'Loss of edits',
    proposed: 'Zero failed saves.',
    models,
    base: head(),
    phase: 'running',
    tasks: [{ task: intake.claim, verify: intake.verify }],
    results: [],
  }
}
function result(winner: 0 | 1 | null): CandidateResult {
  return {
    verdict: winner === null ? 'tie' : 'winner',
    winner,
    rounds: 1,
    assessment: 'Review',
    patch: 'patch',
    evidence: [],
  }
}

test('Decide requires a real project goal and design excerpt before research', () => {
  checkBrief(skills, intake)
  assert.throws(() => checkBrief(skills, { ...intake, goal: 'Invented metric' }), /Quote/)
  assert.throws(() => checkBrief({ ...skills, 'empirical-research': '' }, intake), /three/)
  assert.throws(() => checkBrief(skills, { ...intake, principle: 'invented' }), /Quote/)
})
test('Enforce rejects prose, shell suffixes, traversal and empty commands', () => {
  for (const command of ['node --test', 'node --test tests/price.mjs', 'pytest', 'pnpm test'])
    assert.equal(verification.safeParse(command).success, true, command)
  for (const command of [
    '',
    'Looks great',
    'node --test && true',
    'npm test | cat',
    'node --test ../x',
    'node --test a/../b',
    'node --test --help',
    'npm test; echo yes',
    'node --test $(pwd)',
  ])
    assert.equal(verification.safeParse(command).success, false, command)
})
test('equivalent shell spellings retain the same check without relaxing scope or exit status', () => {
  assert.equal(shellCommand('/usr/bin/bash -lc "cd ./B/&&npm run test;"'), 'cd B && npm test')
  assert.equal(shellCommand("node   --test 'app.test.js'"), 'node --test app.test.js')
  for (const command of [
    'npm test || true',
    'npm test | cat',
    'npm test --skip',
    'npm test; echo ok',
    'npm test\ntrue',
    'npm test &',
    'npm test >out',
    'npm test "$(echo)"',
  ])
    assert.notEqual(shellCommand(command), 'npm test')
})
test('Bun, Mix and .NET summaries distinguish passes, failures and skipped suites', () => {
  for (const [good, bad, skipped] of [
    ['2 pass\n0 fail', '1 pass\n1 fail', '0 pass\n1 skip\n0 fail'],
    ['1 test, 0 failures', '2 tests, 1 failure', '2 tests, 0 failures, 1 skipped, 1 excluded'],
    [
      'Passed! - Failed: 0, Passed: 2, Skipped: 0, Total: 2',
      'Failed! - Failed: 1, Passed: 1, Skipped: 0, Total: 2',
      'Passed! - Failed: 0, Passed: 0, Skipped: 2, Total: 2',
    ],
  ]) {
    assert.equal(suiteVerdict(good, 0, 'completed'), 'passed')
    assert.equal(suiteVerdict(bad, 1, 'failed'), 'failed')
    assert.equal(suiteVerdict(bad, 0, 'completed'), undefined)
    assert.equal(suiteVerdict(skipped, 0, 'completed'), undefined)
  }
})
test('Lead, comparisons and landing distinguish a reproduced failure from runner trouble', () => {
  assert.equal(suiteVerdict('# fail 1', 1, 'failed'), 'failed')
  assert.equal(suiteVerdict('# pass 1', 0, 'completed'), 'passed')
  for (const output of [
    'no tests collected\n# fail 1',
    'ERROR collecting tests\n1 error',
    '# tests 0\n# fail 1',
    '# pass 1',
  ]) {
    assert.equal(suiteVerdict(output, 1, 'failed'), undefined)
  }
  assert.equal(suiteVerdict('# fail 1', 130, 'failed'), undefined)
  assert.equal(suiteVerdict('# pass 2', 0, 'cancelled'), undefined)
})
test('Split requires four distinct models and only rechecks can request another correction', () => {
  const request = { project: 'local/project', revision: 0, action: intake }
  assert.ok(productionRequest.safeParse(request).success)
  assert.equal(
    productionRequest.safeParse({
      ...request,
      action: { ...intake, models: ['first', 'second', 'third', 'FIRST'] },
    }).success,
    false,
  )
  assert.equal(candidateTransition('rechecking', 'correct'), 'correcting')
  assert.throws(() => candidateTransition('building', 'decide'))
})
test('Land cannot queue an unreviewed build or reopen a landed ticket', () => {
  const item = ticket()
  assert.throws(() => moveTicket(item, 'pass'))
  moveTicket(item, 'research')
  assert.throws(() => moveTicket(item, 'pass'))
  moveTicket(item, 'measured')
  assert.throws(() => moveTicket(item, 'pass'))
  moveTicket(item, 'build')
  moveTicket(item, 'tie')
  moveTicket(item, 'choose')
  moveTicket(item, 'land')
  assert.throws(() => moveTicket(item, 'restart'))
})
test('Improve discards ties, regressions and incomplete trials', () => {
  const t = trial()
  assert.equal(trialWon(t), false)
  t.results = [result(null)]
  assert.equal(trialWon(t), false)
  t.results = [result(0)]
  assert.equal(trialWon(t), false)
  t.results = [result(1)]
  assert.equal(trialWon(t), true)
  t.tasks.push({ task: 'Second probe', verify: 'node --test' })
  assert.equal(trialWon(t), false)
  t.results.push({ ...result(null), verdict: 'blocked' })
  assert.equal(trialWon(t), false)
  moveTrial(t, 'discard')
  assert.throws(() => moveTrial(t, 'adopt'))
})
test('Trial edits one line and requires unchanged skill and commit for adoption', () => {
  assert.equal(oneRule('a\nb\nc', 'a\nx\nc'), true)
  assert.equal(oneRule('a\nb\nc', 'a\nc'), true)
  assert.equal(oneRule('a\nb\nc', 'a\nb\nc\nd'), true)
  assert.equal(oneRule('a\nb\nc', 'a\nx\ny'), false)
  assert.equal(oneRule('a\nb', 'a\nb'), false)
  const t = trial()
  moveTrial(t, 'win')
  t.results = [result(1)]
  const state = {
    tickets: [],
    skills: { ...skills },
    trials: [t],
    revision: 1,
    landing: createLanding(),
    history: [],
  }
  assert.throws(
    () => dispatch(state, { type: 'adopt', id: t.id }, '.', () => 'b'.repeat(40)),
    /current/,
  )
  state.skills['design-principles'] = 'A later decision.'
  assert.throws(() => dispatch(state, { type: 'adopt', id: t.id }, '.', head), /current/)
  assert.throws(() => dispatch(state, { type: 'skills', skills }, '.', head), /Trials/)
})
test('Lead baseline must predate the plan and the proof must contain the exact suite', () => {
  const report =
    '## Intent\nPreserve concurrent drafts\n## Baseline\nObserved: save(draft)\n## Work split\n- Builder guards writes\n## Proof\nnode --test\n## Risk\nCheck racing writes'
  const event = (item: object) => JSON.stringify({ type: 'item.completed', item })
  const command = event({
    type: 'command_execution',
    command: 'cat save.ts',
    status: 'completed',
    aggregated_output: 'save(draft)',
    exit_code: 0,
  })
  const plan = event({ type: 'agent_message', text: report })
  assert.equal(assessLead([command, plan], 'node --test')?.type, 'ready')
  assert.equal(assessLead([plan, command], 'node --test'), undefined)
  assert.equal(assessLead([command, plan], 'pnpm test'), undefined)
  assert.equal(assessLead([plan], 'node --test'), undefined)
})
test('Explore every production ticket transition from each reachable phase', () => {
  const events = [
    'research',
    'reject',
    'ask',
    'measured',
    'build',
    'choose',
    'tie',
    'pass',
    'expire',
    'return',
    'land',
    'cancel',
    'fail',
    'restart',
    'pause',
    'resume',
  ] as const
  const pending = [ticket()]
  const visited = new Set<string>()
  while (pending.length) {
    const item = pending.shift()!
    if (visited.has(item.phase)) continue
    visited.add(item.phase)
    for (const event of events) {
      const next = { ...item }
      try {
        moveTicket(next, event)
      } catch {
        assert.deepEqual(next, item)
        continue
      }
      assert.ok(!['landed', 'rejected', 'returned'].includes(item.phase))
      if (next.phase === 'queued') assert.ok(item.phase === 'building' || item.phase === 'choice')
      if (next.phase === 'landed') assert.equal(item.phase, 'queued')
      if (item.phase === 'cancelled' || item.phase === 'failed')
        assert.ok(['restart', 'resume', 'reject'].includes(event))
      pending.push(next)
    }
  }
  assert.equal(visited.size, 12)
})

test('Audit requires five different runnable mutation cases', () => {
  const lines = [
    'missing skill',
    'shell suffix',
    'same author',
    'skipped landing',
    'adopted tie',
  ].map((name, index) => 'ok ' + (index + 1) + ' - Mutation ' + (index + 1) + ' ' + name)
  const full = lines.join('\n')
  assert.ok(mutationCoverage(full))
  assert.equal(mutationCoverage(full.replace('shell suffix', 'missing skill')), false)
  assert.equal(mutationCoverage(full.replace('adopted tie', 'adopted tie # SKIP')), false)
  assert.equal(mutationCoverage(full.replace('ok 5', 'not ok 5')), false)
  assert.equal(mutationCoverage(full.replaceAll(/ok \d - /g, '')), false)
})
