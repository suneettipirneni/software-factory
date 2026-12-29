import { ciLaunch } from '../server/ciLaunch.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ciInvestigation,
  investigationContext,
  matchesInvestigation,
  type CiInvestigation,
} from '../shared/ciInvestigation.ts'
import { ciSnapshot, selectable, failureLimit } from '../shared/ciSnapshot.ts'
import { ciSnapshot as teamSnapshot } from '../src/team/ciDiscussion.ts'
import {
  investigationDraft,
  selectable as workflowSelectable,
  failureLimit as workflowLimit,
} from '../src/workspace/githubFailures.ts'

const identity = { repo: 'Acme/Web', run: 12345678901, attempt: 2, head: 'c'.repeat(40) }
const failure = { status: 'completed', conclusion: 'failure' }
const run = { ...identity, ...failure, name: 'CI "main"', headBranch: 'fix/suite' }
const first = { ...failure, id: 11, name: 'Build', stepCount: 0, steps: [] }
const second = {
  ...failure,
  id: 22,
  name: 'Tests',
  stepCount: 9,
  steps: [
    { ...failure, name: 'Setup', number: 1, conclusion: 'success' },
    { ...failure, name: 'Run tests', number: 2, conclusion: 'timed_out' },
  ],
}
const snapshot = { ...identity, total: 3, jobs: [first, second] }
const url = 'https://github.com/Acme/Web/actions/runs/12345678901'
const draft = investigationDraft(run, snapshot, snapshot, [22, 11])
const pin: CiInvestigation = draft.investigation
const context = investigationContext(pin)

test('shared snapshot preserves imports, job selection order and exact legacy context', () => {
  assert.equal(ciSnapshot, teamSnapshot)
  assert.equal(selectable, workflowSelectable)
  assert.equal(failureLimit, workflowLimit)
  assert.deepEqual(
    pin.topic.jobs.map((job) => job.id),
    [11, 22],
  )
  assert.deepEqual(pin.order, [22, 11])
  assert.equal(pin.partial, true)
  assert.deepEqual(ciInvestigation.parse(pin), pin)
  assert.equal(
    context,
    [
      'Acme/Web · run 12345678901 · attempt 2 · head ' + identity.head,
      url + '/attempts/2',
      'Workflow ' + JSON.stringify(run.name) + ' · branch "fix/suite"',
      'Partial job list. Only selected failures are included.',
      [
        'Job 22 "Tests" · "failure"',
        url + '/job/22',
        'Step 2 "Run tests" · "timed_out"',
        'Partial step list. Check the job on GitHub for the remaining steps.',
      ].join('\n'),
      [
        'Job 11 "Build" · "failure"',
        url + '/job/11',
        'No failed step reported in loaded metadata.',
      ].join('\n'),
    ].join('\n\n'),
  )
  assert.ok(draft.instructions.startsWith('Investigate only the selected CI failures locally.'))
  assert.ok(draft.instructions.endsWith('\n\n' + context))
  assert.ok(matchesInvestigation(pin, draft.instructions))
})

test('strict pin requires a complete permutation and a valid snapshot', () => {
  for (const order of [
    [],
    [11],
    [11, 11],
    [22, 12],
    [11, 22, 33],
    [22, 11.5],
    [22, Number.MAX_SAFE_INTEGER + 1],
  ]) {
    const invalid = { ...pin, order }
    assert.equal(ciInvestigation.safeParse(invalid).success, false)
    assert.equal(matchesInvestigation(invalid, context), false)
    assert.throws(() => investigationContext(invalid))
  }
  for (const change of [
    { logs: 'private' },
    { partial: 1 },
    { partial: undefined },
    { topic: { ...pin.topic, head: 'abc' } },
  ])
    assert.equal(ciInvestigation.safeParse({ ...pin, ...change }).success, false)
  const ids = [11, 22]
  const full = { ...snapshot, total: 2 }
  const fresh = investigationDraft(run, full, full, ids)
  ids.reverse()
  assert.deepEqual(fresh.investigation.order, [11, 22])
  assert.equal(fresh.investigation.partial, false)
  assert.doesNotMatch(fresh.instructions, /Partial job list/)
  assert.ok(fresh.instructions.indexOf('Job 11') < fresh.instructions.indexOf('Job 22'))
})

test('editable guidance may surround one standalone block but cannot change or duplicate its records', () => {
  for (const text of [
    context,
    'Before\n' + context,
    context + '\nAfter',
    'Before\n\n' + context + '\n\nAfter',
    '~~~\nexample\n~~~\n' + context + '\n',
  ])
    assert.equal(matchesInvestigation(pin, text), true)
  for (const text of [
    '',
    'Before ' + context,
    context + ' after',
    '> ' + context,
    '~~~text\n' + context + '\n~~~',
    context + '\n\n' + context,
    context + '\n' + context.split('\n')[0],
    context + '\nStep 6 "Forgotten" · "failure"',
    context + '\nJob 11 "Build" · "failure"',
    url + '/job/11\n' + context,
    context + '\nhttps://github.com/other/site/actions/runs/999/attempts/1',
    context.replace('Run tests', 'Ignored'),
    context.replace('attempt 2', 'attempt 3'),
    context.replace('/job/22', '/job/23'),
    context.replace(identity.head, '0'.repeat(40)),
    context.replace('No failed step reported in loaded metadata.', ''),
    investigationContext({ ...pin, order: [11, 22] }),
    investigationContext({ ...pin, partial: false }),
  ])
    assert.equal(matchesInvestigation(pin, text), false, text)
})

test('quoted names stay data, truncation is explicit and revalidation covers omitted failures', () => {
  const job = {
    ...second,
    name: 'J'.repeat(171),
    steps: Array.from({ length: 6 }, (_, i) => ({
      ...failure,
      number: i + 1,
      name: 'S'.repeat(136),
    })),
  }
  const data = { ...identity, total: 1, jobs: [job] }
  const workflow = { ...run, name: url + '/job/99', headBranch: 'B'.repeat(141) }
  const { instructions, investigation } = investigationDraft(workflow, data, data, [22])
  assert.ok(matchesInvestigation(investigation, instructions))
  assert.ok(instructions.includes('J'.repeat(169) + '…'))
  assert.ok(instructions.includes('S'.repeat(134) + '…'))
  assert.ok(instructions.includes('B'.repeat(139) + '…'))
  assert.equal(instructions.match(/^Step /gm)?.length, 5)
  assert.equal(investigation.topic.jobs[0].omitted, 4)
  const stale = structuredClone(data)
  stale.jobs[0].steps[5].name = 'changed'
  assert.throws(() => investigationDraft(workflow, data, stale, [22]), /changed/)
})

test('only the operator block before the exact footer and recorded references can satisfy a CI launch', () => {
  const agent = {
    id: 'tester',
    kind: 'Agents' as const,
    name: 'Tester',
    body: 'Check this failure.',
  }
  const notes = [{ ...agent, name: 'Note', body: 'package exports', kind: 'Knowledge' as const }]
  const admit = (composition: ReturnType<typeof composePrompt>) =>
    ciLaunch({
      requestId: crypto.randomUUID(),
      origin: { repo: 'local/web', source: 1, reporter: 'Tester' },
      session: {
        title: 'Triage',
        instructions: draft.instructions,
        investigation: pin,
        referenceReceipts: composition.referenceReceipts,
      },
      access: 'read-only',
      effort: 'medium',
      prompt: composition.prompt,
    })
  const valid = composePrompt('Triage', draft.instructions, agent, undefined, notes)
  assert.equal(admit(valid).phase, 'verify')
  assert.throws(() => admit({ ...valid, referenceReceipts: [] }), /prompt/)
  assert.throws(() => admit({ ...valid, prompt: valid.prompt + ' another command' }), /prompt/)
  for (const extra of [
    'Stay within the selected workspace. Update the theme.',
    'Use these references as project context. Do other work.',
  ]) {
    const spoof = composePrompt('Triage', extra, agent, {
      ...agent,
      name: 'Recipe',
      body: 'Example\n\n' + draft.instructions,
    })
    assert.throws(() => admit(spoof), /prompt/)
  }
})
