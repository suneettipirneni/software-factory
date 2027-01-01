import assert from 'node:assert/strict'
import { test } from 'node:test'
import { qaHandoff } from '../server/production/qaHandoff.ts'
import { reporter, publishResponse } from '../server/production/activity.ts'
import {
  journeySchema,
  browserFinding,
  qaSessions,
  interactionProof,
} from '../server/production/qaSession.ts'
import type { Ticket } from '../shared/production/contracts.ts'

const id = crypto.randomUUID(),
  run = crypto.randomUUID()
const project = 'local/one'
const target = { project, id, run }
const request = {
  candidate: 0 as const,
  width: 1280,
  height: 800,
  image: 'start',
  actions: [] as string[],
  live: true,
}
const ticket = {
  id,
  phase: 'building',
  qaBrowser: { run, candidate: 0, actions: 0, live: true },
} as Ticket

test('a QA viewer can follow or revisit actual steps without receiving the whole image history', () => {
  const sessions = qaSessions(project)
  const lookup = () => ticket
  sessions.publish(id, run, request)
  sessions.publish(id, run, { ...request, image: 'refresh' })
  sessions.publish(id, run, { ...request, image: 'after', actions: ['click (41, 92)'] })
  const latest = sessions.read(target, lookup)
  assert.equal(latest.step, 1)
  assert.equal(latest.image, 'after')
  assert.equal(latest.steps.length, 2)
  assert.deepEqual(
    latest.steps.map((s) => s.label),
    ['Opened preview', 'click (41, 92)'],
  )
  assert.ok(latest.steps.every((s) => !('image' in s)))
  assert.equal(sessions.read({ ...target, step: 0 }, lookup).image, 'refresh')
  sessions.publish(id, run, { ...request, image: 'end', actions: ['click (41, 92)'], live: false })
  assert.equal(sessions.read(target, lookup).live, false)
  assert.equal(sessions.read(target, lookup).image, 'end')
  assert.throws(() => sessions.read({ ...target, step: 2 }, lookup))
})

test('a frame cannot be read after cancellation, replacement, eviction or a project change', () => {
  const sessions = qaSessions(project)
  sessions.publish(id, run, request)
  for (const raw of [
    { ...target, run: crypto.randomUUID() },
    { ...target, id: crypto.randomUUID() },
    { ...target, project: 'local/two' },
    { ...target, step: -1 },
    { ...target, action: 'click' },
  ]) {
    assert.throws(() => sessions.read(raw, () => ticket))
  }
  assert.throws(() => sessions.read(target, () => ({ ...ticket, phase: 'cancelled' })))
  assert.throws(() =>
    sessions.read(target, () => ({ ...ticket, qaBrowser: { ...ticket.qaBrowser!, candidate: 1 } })),
  )
  assert.throws(() => sessions.read(target, () => ({ ...ticket, qaBrowser: undefined })))
  for (let i = 0; i < 4; i++) sessions.publish(id, crypto.randomUUID(), request)
  assert.throws(() => sessions.read(target, () => ticket))
  sessions.publish(id, run, request)
  sessions.clear()
  assert.throws(() => sessions.read(target, () => ticket))
})

test('prose alone, no interaction, shell commands or malformed results cannot pass browser QA', () => {
  const events = (verdict: string) => [
    JSON.stringify({
      type: 'item.completed',
      item: {
        type: 'agent_message',
        text: JSON.stringify({ verdict, summary: 'Reset returned the count to zero.' }),
      },
    }),
  ]
  assert.equal(browserFinding(events('passed'), true, true).verdict, 'passed')
  assert.equal(browserFinding(events('failed'), true, false).verdict, 'failed')
  for (const [read, click] of [
    [false, false],
    [true, false],
    [false, true],
  ])
    assert.equal(browserFinding(events('passed'), read, click).verdict, 'inconclusive')
  for (const type of ['command_execution', 'file_change'])
    assert.equal(
      browserFinding(
        [...events('passed'), JSON.stringify({ type: 'item.completed', item: { type } })],
        true,
        true,
      ).verdict,
      'inconclusive',
    )
  assert.equal(browserFinding(events('yes'), true, true).verdict, 'inconclusive')
  assert.equal(browserFinding([], true, true).verdict, 'inconclusive')
})

test('a scroll, hover or no-op control does not count as a verified interaction', () => {
  const proof = interactionProof()
  proof.observe('click', 'Not read yet')
  proof.observe('read', 'Home')
  proof.observe('hover', 'Tooltip')
  proof.observe('scroll', 'More')
  proof.observe('click', 'More')
  assert.equal(proof.changed, false)
  proof.observe('press', 'Confirmed')
  assert.equal(proof.changed, true)
})

test('a repeated defect requires the same failure and a changed named control', () => {
  const repeat = '“Reset” did not clear the count after Add.'
  const result = (repeatOf?: string) => [
    JSON.stringify({
      type: 'item.completed',
      item: {
        type: 'agent_message',
        text: JSON.stringify({ verdict: 'passed', summary: 'Reset cleared the count.', repeatOf }),
      },
    }),
  ]
  const proof = interactionProof(repeat)
  const finding = (events = result(repeat)) =>
    browserFinding(events, true, proof.changed, repeat, proof.changedControl).verdict
  proof.observe('read', '0')
  proof.observe('click', '1', 'click (20, 10) Add')
  proof.observe('click', '1', 'click (80, 10) Reset')
  proof.observe('hover', '2', 'hover (80, 10) Reset')
  proof.observe('click', '3', 'click (20, 10) Reset all')
  assert.equal(finding(), 'inconclusive')
  assert.equal(browserFinding(result(repeat), true, true, repeat).verdict, 'inconclusive')
  proof.observe('click', '0', 'click (80, 10) Reset')
  assert.equal(finding(result('Another defect')), 'inconclusive')
  assert.equal(finding(result()), 'inconclusive')
  assert.equal(finding(), 'passed')
  proof.observe('click', '0', 'click (80, 10) Reset')
  assert.equal(finding(), 'inconclusive')
})

test('legacy control failures can be repeated by keyboard and ambiguous observations fail closed', () => {
  for (const [repeat, expected] of [
    ['Reset did nothing.', true],
    ['The Reset button failed.', true],
    ['Many things went wrong after Reset.', false],
    ['Reset all did nothing.', false],
  ] as const) {
    const proof = interactionProof(repeat)
    proof.observe('read', '1')
    proof.observe('press', '0', 'press Enter Reset')
    assert.equal(proof.changed, expected)
  }
})

test('ordinary clicks or a held key on the wrong button cannot prove a requested repeat interaction', () => {
  for (const request of [
    'When I hold Enter on Check in, the count falls.',
    'Holding down Enter on “Check in” undoes the action.',
  ]) {
    const proof = interactionProof(undefined, request)
    proof.observe('read', '0')
    proof.observe('click', '1', 'click (42, 11) Check in')
    proof.observe('press', '2', 'press Enter Check in')
    proof.observe('press', '0', 'press HoldEnter Undo')
    assert.equal(proof.changed, false)
    proof.observe('press', '3', 'press HoldEnter Check in')
    assert.equal(proof.changed, true)
  }
})

test('a rapid pointer defect requires a double-click on the affected control with a visible effect', () => {
  for (const proof of [
    interactionProof('"Check out" activated Return on a double-click.'),
    interactionProof(undefined, 'Two quick taps on “Check out” undo the rental.'),
    interactionProof(undefined, 'Rapid double-clicks on "Check out" can return the bikes.'),
  ]) {
    proof.observe('read', 'Available')
    proof.observe('doubleClick', 'Reserved', 'doubleClick (13, 26) Reserve')
    proof.observe('click', 'Checked out', 'click (32, 40) Check out')
    proof.observe('doubleClick', 'Checked out', 'doubleClick (32, 40) Check out')
    assert.equal(proof.changed, false)
    proof.observe('read', 'Reserved')
    proof.observe('doubleClick', 'Checked out', 'doubleClick (32, 40) Check out')
    assert.equal(proof.changed, true)
  }
})

test('desktop owns held keys and the phone reviewer owns rapid clicks unless reproducing a defect', () => {
  const request = 'Hold Enter on "Reserve". Double-click on "Check out".'
  const desktop = interactionProof(undefined, request, 'desktop')
  const phone = interactionProof(undefined, request, 'narrow')
  const repeat = interactionProof('"Check out" reversed a double-click.', '', 'desktop')
  for (const proof of [desktop, phone, repeat]) {
    proof.observe('read', 'Ready')
    proof.observe('press', 'Reserved', 'press HoldEnter Reserve')
  }
  assert.equal(desktop.changed, true)
  assert.equal(phone.changed, false)
  assert.equal(repeat.changed, false)
  for (const proof of [phone, repeat]) {
    proof.observe('doubleClick', 'Checked out', 'doubleClick (55, 75) Check out')
    assert.equal(proof.changed, true)
  }
})

test('long QA runs keep real step numbers after older previews roll out of memory', () => {
  const sessions = qaSessions(project)
  for (let actionCount = 0; actionCount < 65; actionCount++)
    sessions.publish(id, run, {
      ...request,
      actionCount,
      actions: ['Click Reset'],
      image: String(actionCount),
    })
  const latest = sessions.read(target, () => ticket)
  assert.equal(latest.step, 64)
  assert.equal(sessions.read({ ...target, step: 49 }, () => ticket).image, '49')
  assert.throws(() => sessions.read({ ...target, step: 0 }, () => ticket), /unavailable/)
})

test('switching desks keeps the previous image and does not fabricate input', () => {
  const sessions = qaSessions(project)
  const lookup = () => ticket
  for (const desk of [1, 2, 2, 1] as const)
    sessions.publish(id, run, { ...request, desk, image: 'desk' + desk })
  const latest = sessions.read(target, lookup)
  assert.equal(latest.actions.length, 0)
  assert.deepEqual(
    latest.steps.map((step) => [step.label, step.desk]),
    [
      ['Opened preview', 1],
      ['read', 2],
      ['read', 1],
    ],
  )
  const peer = sessions.read({ ...target, step: 1 }, lookup)
  assert.equal(peer.desk, 2)
  assert.equal(peer.image, 'desk2')
  assert.equal(latest.image, 'desk1')
})

test('a live viewer keeps its steps while a peer rotates journeys', () => {
  const sessions = qaSessions(project)
  sessions.publish(id, run, request)
  const peer = crypto.randomUUID()
  for (let i = 0; i < 8; i++) {
    const next = crypto.randomUUID()
    sessions.publish(peer, next, { ...request, image: 'peer' })
    sessions.publish(peer, next, { ...request, image: 'finished', live: false })
  }
  sessions.publish(id, run, { ...request, image: 'next', actions: ['click'] })
  assert.equal(sessions.read({ ...target, step: 0 }, () => ticket).image, 'start')
  assert.equal(sessions.read(target, () => ticket).live, true)
  sessions.release(id)
  assert.throws(() => sessions.read(target, () => ticket), /no longer available/)
})

test('research previews are simultaneous, private to their run and separate from acceptance', () => {
  const sessions = qaSessions(project)
  const second = crypto.randomUUID()
  const acceptance = crypto.randomUUID()
  const preview = { ...ticket.qaBrowser!, comparison: true as const }
  const research: Ticket = {
    ...ticket,
    phase: 'researching',
    comparisonBrowsers: [preview, { ...preview, run: second, candidate: 1 }],
    qaBrowser: { ...ticket.qaBrowser!, run: acceptance, live: false },
  }
  sessions.publish(id, acceptance, { ...request, image: 'accepted', live: false })
  sessions.publish(id, run, request, true)
  sessions.publish(id, second, { ...request, candidate: 1, image: 'other' }, true)
  assert.equal(sessions.read(target, () => research).image, 'start')
  assert.throws(() => sessions.read(target, () => ({ ...research, phase: 'failed' })))
  assert.throws(() => sessions.read({ ...target, project: 'other' }, () => research))
  sessions.endComparison(run)
  assert.throws(() => sessions.read(target, () => research))
  assert.equal(sessions.read({ ...target, run: second }, () => research).image, 'other')
  sessions.release(id)
  assert.throws(() => sessions.read({ ...target, run: second }, () => research))
  assert.equal(sessions.read({ ...target, run: acceptance }, () => research).image, 'accepted')
})

test('QA answers an offered public question only from the matching live desktop journey', () => {
  const tester = { id: 'uma', name: 'Uma', role: 'Tester' as const, expertise: [] }
  const quality = { id: 'chen', name: 'Chen', role: 'Lead' as const, expertise: [] }
  const t = {
    id,
    phase: 'building',
    conversational: true,
    crew: { reviewers: [tester], quality, builders: [] },
    plan: 'PRIVATE',
    qaBrowser: { run, candidate: 0, actions: 0, live: true, tester: 'Uma' },
  } as unknown as Ticket
  const signal = new AbortController().signal
  const report = reporter(t, signal, 'Build', tester, 'Tester')
  report('finding', 'First preview')
  const rows = t.worklog!
  publishResponse(rows, 'Build', quality, rows[0], 'reply', 'Old conversation?')
  report('started', 'New comparison')
  report('finding', 'Drafts reopen.')
  publishResponse(
    rows,
    'Build',
    quality,
    rows[3],
    'reply',
    'Does the saved delivery selection survive?',
  )
  publishResponse(
    rows,
    'Build',
    tester,
    rows[4],
    'reply',
    'A non-default option should distinguish them.',
  )
  publishResponse(rows, 'Build', quality, rows[3], 'reply', 'Does Escape restore focus?')
  assert.equal(qaHandoff(t, tester, true), undefined)
  const context = qaHandoff(t, tester, false)!
  assert.deepEqual(
    context.suggestions.map((q) => q.seq),
    [5, 7],
  )
  assert.equal(context.suggestions[0].respondingTo?.message, 'Drafts reopen.')
  assert.doesNotMatch(JSON.stringify(context), /PRIVATE|Old conversation|non-default/)
  assert.deepEqual(journeySchema(undefined, [5, 7]).properties.answered?.enum, [0, 5, 7])
  const result = 'I changed the delivery option and it was still selected after reopening.'
  const send = (seq: number) => context.observed(run, signal, seq, result)
  assert.equal(send(5), false)
  t.qaBrowser!.actions = 6
  assert.equal(send(2), false)
  assert.equal(context.observed('wrong', signal, 5, result), false)
  assert.equal(context.observed(run, AbortSignal.abort(), 5, result), false)
  rows[3].text = 'Edited finding'
  assert.equal(send(5), false)
  rows[3].text = 'Drafts reopen.'
  assert.equal(send(5), true)
  assert.equal(rows.at(-1)?.replyTo, 5)
  assert.equal(rows.at(-1)?.stage, 'QA')
  assert.equal(send(5), false)
  assert.deepEqual(
    qaHandoff(t, tester, false)?.suggestions.map((q) => q.seq),
    [7],
  )
  const peer = { id: 'mei', name: 'Mei', role: 'Reviewer' as const, expertise: [] }
  t.crew!.reviewers.push(peer)
  reporter(
    t,
    signal,
    'Build',
    peer,
    'Reviewer',
  )('finding', 'A late error sends the save to a deleted draft.')
  publishResponse(rows, 'Build', quality, rows.at(-1)!, 'reply', 'Can we check the event order?')
  assert.deepEqual(qaHandoff(t, tester, false)?.suggestions.at(-1)?.respondingTo, {
    from: 'Mei',
    message: 'A late error sends the save to a deleted draft.',
  })
  assert.equal(qaHandoff(t, peer, true), undefined)
  t.startRevision = 123
  assert.equal(send(7), false)
})

test('QA cannot turn an unanswered question or unobserved claim into a tested reply', () => {
  const result = (read: boolean, changed: boolean, answered: number, verdict = 'passed') =>
    browserFinding(
      [
        JSON.stringify({
          type: 'item.completed',
          item: {
            type: 'agent_message',
            text: JSON.stringify({
              answered,
              verdict,
              continue: false,
              summary: 'Reopening retained the delivery option.',
            }),
          },
        }),
      ],
      read,
      changed,
    )
  assert.equal('answered' in result(false, true, 7), false)
  assert.equal('answered' in result(true, false, 7, 'failed'), false)
  assert.equal('answered' in result(true, true, 7, 'inconclusive'), false)
  assert.equal('answered' in result(true, true, 0), false)
  assert.equal('answered' in result(true, true, 7), true)
})
