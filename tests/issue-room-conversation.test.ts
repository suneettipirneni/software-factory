import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observeWork, reporter, workConversation } from '../server/production/activity.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import type { Specialist } from '../shared/production/staffing.ts'
import { issueChannels } from '../src/team/issueChannels.ts'
import { channelTimeline, workMessages } from '../src/team/workMessages.ts'
import { openStore } from '../server/storage.ts'
import { createLanding } from '../server/production/lander.ts'

const engineer: Specialist = { id: 'eng', name: 'Maya', role: 'Builder', expertise: [] }
const tester: Specialist = { id: 'qa', name: 'Jamie', role: 'Tester', expertise: [] }
const lead: Specialist = { id: 'lead', name: 'Ben', role: 'Lead', expertise: [] }
function issue(id = 'ticket-one') {
  return {
    id,
    title: 'Double tap',
    boardIssue: 'ISS-4',
    phase: 'building',
    conversational: true,
    crew: { lead, builders: [engineer], reviewers: [{ ...tester, id: 'blind' }], quality: tester },
  } as Ticket
}
function client(ticket: Ticket, person: Specialist, blind = false) {
  const stop = new AbortController()
  const session = workConversation(ticket, stop.signal, 'Build', person, blind)
  const observe = observeWork(
    reporter(ticket, stop.signal, 'Build', person, person.role),
    'pnpm test',
    'verify',
    session?.receive,
  )
  return {
    stop,
    close: () => session?.close(),
    prompt: session?.prompt,
    say(text: string) {
      observe(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }))
    },
  }
}

test('an admitted issue exchange keeps the mobile finding, corroboration and social message in the right room', () => {
  const ticket = issue()
  client(ticket, engineer).say('TEAM: On mobile, tapping twice saves two records.')
  const reviewer = client(ticket, tester)
  assert.match(reviewer.prompt!, /On mobile, tapping twice saves two records/)
  reviewer.say('TEAM REPLY ticket-one/1: Maya, I reproduced it at 320px with two quick taps.')
  reviewer.say('TEAM REACTION ticket-one/1: 🙌')
  client(ticket, tester).say('TEAM SOCIAL ticket-one/1: Nice catch, Maya.')
  const room = issueChannels('local/project', [], [ticket]).get('iss-4')!
  const messages = workMessages(ticket, room.anchor)
  assert.deepEqual(
    messages[0].reactions?.map((r) => [r.author, r.body]),
    [['Jamie', '🙌']],
  )
  assert.deepEqual(
    messages.map((m) => [m.channel, m.author, m.body]),
    [
      ['iss-4', 'Maya', 'On mobile, tapping twice saves two records.'],
      ['iss-4', 'Jamie', 'Maya, I reproduced it at 320px with two quick taps.'],
      ['iss-4', 'Jamie', 'Nice catch, Maya.'],
    ],
  )
  assert.deepEqual(
    ticket.worklog?.slice(1).map((r) => [r.kind, r.replyTo, r.to]),
    [
      ['reply', 1, 'Maya'],
      ['reaction', 1, undefined],
      ['social', 1, undefined],
    ],
  )
})

test('a live issue response cannot follow a ticket to a different room', () => {
  for (const moved of [{ boardIssue: 'ISS-5' }, { id: 'ticket-two' }]) {
    const ticket = issue()
    client(ticket, engineer).say('TEAM: Can you confirm at 320px?')
    const delayed = client(ticket, tester)
    Object.assign(ticket, moved)
    const before = structuredClone(ticket)
    delayed.say('TEAM REPLY ticket-one/1: Confirmed.')
    delayed.say('TEAM REACTION ticket-one/1: 🙌')
    delayed.say('TEAM: Confirmed on mobile.')
    assert.deepEqual(ticket, before)
  }
})

test('a delayed reply cannot attach to an edited finding with the same sequence number', () => {
  const ticket = issue()
  client(ticket, engineer).say('TEAM: Two taps create two records.')
  const delayed = client(ticket, tester)
  ticket.worklog![0].text = 'Correction: the second record is only a preview.'
  delayed.say('TEAM REPLY ticket-one/1: I confirmed both records were saved.')
  assert.deepEqual(
    workMessages(ticket, issueChannels('local/project', [], [ticket]).get('iss-4')!.anchor).map(
      (post) => post.body,
    ),
    ['Correction: the second record is only a preview.'],
  )
  client(ticket, tester).say('TEAM REPLY ticket-one/1: I confirmed the preview disappears.')
  assert.equal(ticket.worklog!.at(-1)?.text, 'I confirmed the preview disappears.')
})

test('two clients observe one ticket in opposite orders, retry across reload, and reject stale edits', (t) => {
  const store = openStore(process.cwd(), ':memory:')
  t.after(() => store.close())
  for (const order of [
    [tester, lead],
    [lead, tester],
  ]) {
    const ticket = issue()
    client(ticket, engineer).say('TEAM: Can someone check the narrow layout?')
    const first = client(ticket, order[0])
    const second = client(ticket, order[1])
    second.say('TEAM REACTION ticket-one/1: 🙌')
    first.say('TEAM REACTION ticket-one/1: 🎉')
    first.say('TEAM REACTION ticket-one/1: ❤️')
    store.saveProduction('local/project', {
      revision: 1,
      tickets: [ticket],
      trials: [],
      history: [],
      landing: createLanding(),
      skills: { 'design-principles': '', 'project-goals': '', 'empirical-research': '' },
    })
    assert.equal(store.readProduction('local/elsewhere'), undefined)
    const reopened = store.readProduction('local/project')!.tickets[0]
    client(reopened, order[1]).say('TEAM REACTION ticket-one/1: 🙌')
    const before = structuredClone(reopened.worklog)
    const retry = client(reopened, order[0])
    retry.say('TEAM REPLY ticket-one/2: A reaction is not a conversation starter.')
    retry.say('TEAM SOCIAL ticket-two/1: Wrong ticket.')
    retry.say('TEAM REACTION ticket-one/1: arbitrary text')
    retry.say('Private final report')
    retry.stop.abort()
    retry.say('TEAM SOCIAL ticket-one/1: Too late.')
    client(reopened, engineer).say('TEAM REPLY ticket-one/1: Self reply.')
    assert.deepEqual(reopened.worklog, before)
    assert.deepEqual(
      before!.slice(1).map((r) => [r.agent, r.text]),
      [
        [order[1].id, '🙌'],
        [order[0].id, '🎉'],
      ],
    )
    assert.equal(reopened.phase, 'building')
    assert.equal(reopened.approval, undefined)
  }
})

test('all three-action sequences over two rooms preserve exactly the admitted reactions', () => {
  // Enumerate in length order. The trace in a failed assertion is the shortest reproducer.
  const actions = ['react-left', 'react-right', 'wrong-room', 'reload', 'stop-left'] as const
  type Action = (typeof actions)[number]
  function replay(trace: Action[]) {
    const tickets = [issue('left'), issue('right')]
    for (const ticket of tickets) client(ticket, engineer).say('TEAM: Please verify the fix.')
    let desks = tickets.map((ticket, i) => client(ticket, i === 0 ? tester : lead))
    const expected = new Set<number>()
    let stopped = false
    for (const action of trace) {
      switch (action) {
        case 'react-left':
          desks[0].say('TEAM REACTION left/1: 🙌')
          if (!stopped) expected.add(0)
          break
        case 'react-right':
          desks[1].say('TEAM REACTION right/1: 🙌')
          expected.add(1)
          break
        case 'wrong-room':
          desks[0].say('TEAM REACTION right/1: 🎉')
          break
        case 'stop-left':
          desks[0].stop.abort()
          stopped = true
          break
        case 'reload':
          desks.forEach((desk) => desk.stop.abort())
          desks = tickets.map((ticket, i) => client(ticket, i === 0 ? tester : lead))
          stopped = false
      }
      for (const [i, ticket] of tickets.entries()) {
        assert.deepEqual(
          ticket.worklog!.slice(1).map((row) => [row.agent, row.replyTo, row.text]),
          expected.has(i) ? [[i === 0 ? 'qa' : 'lead', 1, '🙌']] : [],
          JSON.stringify(trace),
        )
      }
    }
  }
  let paths: Action[][] = [[]]
  for (let length = 1; length <= 3; length++) {
    paths = paths.flatMap((path) => actions.map((action) => [...path, action]))
    paths.forEach(replay)
  }
})

test('blind assignments receive only a lead handoff and journals reject targets added after dispatch', () => {
  const ticket = issue()
  client(ticket, engineer).say('TEAM: My candidate has an alternate implementation.')
  assert.equal(client(ticket, tester, true).prompt, undefined)
  client(ticket, lead).say('TEAM: Check the mobile layout independently.')
  const blind = client(ticket, tester, true)
  assert.doesNotMatch(blind.prompt!, /alternate implementation/)
  assert.match(blind.prompt!, /Check the mobile layout independently/)
  client(ticket, lead).say('TEAM: Another observation.')
  blind.say('TEAM REPLY ticket-one/1: Hidden colleague.')
  blind.say('TEAM REPLY ticket-one/3: Arrived later.')
  assert.equal(ticket.worklog!.length, 3)
  blind.say('TEAM REPLY ticket-one/2: I will check mobile.')
  assert.equal(ticket.worklog!.at(-1)?.to, 'Ben')
  blind.close()
  blind.say('TEAM SOCIAL ticket-one/2: This arrived after my turn.')
  assert.equal(ticket.worklog!.length, 4)
})

test('the live issue card precedes a same-timestamp exchange and sign-off follows it', () => {
  const ticket = issue()
  client(ticket, engineer).say('TEAM: Double tap creates two rows.')
  client(ticket, tester).say('TEAM REPLY ticket-one/1: Confirmed on mobile.')
  for (const row of ticket.worklog!) row.at = 123
  const { anchor } = issueChannels('app', [], [ticket]).get('iss-4')!
  const index = new Map([[anchor, [{ ticket, post: anchor, label: '', detail: '' }]]])
  const order = () => channelTimeline([anchor], index).map((r) => r.author)
  assert.deepEqual(order(), ['Factory', 'Maya', 'Jamie'])
  ticket.phase = 'decision'
  assert.deepEqual(order(), ['Maya', 'Jamie', 'Factory'])
})

test('a staffed blind reviewer never gets a builder finding, even without a caller flag', () => {
  const ticket = issue()
  const reviewer: Specialist = { ...tester, id: 'reviewer', role: 'Reviewer' }
  ticket.crew!.reviewers[0] = reviewer
  client(ticket, engineer).say('TEAM: Secret implementation clue.')
  client(ticket, lead).say('TEAM: Check mobile independently.')
  const blind = client(ticket, reviewer)
  assert.match(blind.prompt!, /Check mobile independently/)
  assert.doesNotMatch(blind.prompt!, /Secret implementation clue/)
  blind.say('TEAM REPLY ticket-one/1: I saw the clue.')
  assert.equal(ticket.worklog!.length, 2)
})
