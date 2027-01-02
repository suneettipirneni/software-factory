import { randomUUID } from 'node:crypto'
import { issuePeople } from '../server/production/issuePeople.ts'
import { humanChat } from '../src/team/humanChat.ts'
import type { TeamPost } from '../shared/contracts.ts'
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

test('builders can catch up during a turn without exposing live notes to blind reviewers', () => {
  const ticket = issue()
  const ben = { ...engineer, id: 'ben', name: 'Ben' }
  ticket.crew!.builders[1] = ben
  const stop = new AbortController()
  const room = workConversation(ticket, stop.signal, 'Build', ben)!
  const author = workConversation(ticket, stop.signal, 'Build', engineer)!
  const maya = client(ticket, engineer)
  maya.say('TEAM: A late response can duplicate the edited draft.')
  room.receive('TEAM REACTION ticket-one/1: 👀')
  assert.equal(ticket.worklog!.length, 1)
  assert.equal(room.read!('first').messages[0].target, 'ticket-one/1')
  room.receive('TEAM REACTION ticket-one/1: 👀')
  room.receive('TEAM REPLY ticket-one/1: Maya, I reproduced this with a timeout.')
  assert.deepEqual(
    ticket.worklog!.map((r) => r.kind),
    ['finding', 'reaction', 'reply'],
  )
  const reply = author.read!('reply').messages
  assert.equal(reply[0].responses?.[1].from, 'Ben')
  assert.equal(reply[0].target, undefined)
  assert.equal(
    workConversation(ticket, stop.signal, 'Build', ticket.crew!.reviewers[0])?.read,
    undefined,
  )
  room.close()
  assert.deepEqual(room.read!('first').messages, [])
})

test('a returning worker sees a buried direct question, its correction and the full intervening history', () => {
  const ticket = issue()
  const stop = new AbortController()
  const post = reporter(ticket, stop.signal, 'Build', lead, 'Lead')
  post('finding', '@Maya can you confirm the currency?')
  client(ticket, tester).say('TEAM REPLY ticket-one/1: Euros only.')
  for (let i = 1; i <= 17; i++) post('finding', 'Observation ' + i)
  const worker = workConversation(ticket, stop.signal, 'Build', engineer)!
  assert.match(worker.prompt, /confirm the currency.*Euros only/s)
  assert.doesNotMatch(worker.prompt, /Observation 6\b/)
  assert.match(JSON.stringify(worker.read!('older', 'earlier')), /Observation 6\b/)
  const other = workConversation(ticket, stop.signal, 'Build', tester)!
  assert.doesNotMatch(other.prompt, /confirm the currency/)
})

test('a direct ping behind a burst arrives on the read it triggered without skipping or repeating other messages', () => {
  const ticket = issue()
  const stop = new AbortController()
  const maya = workConversation(ticket, stop.signal, 'Build', engineer)!
  const jamie = workConversation(ticket, stop.signal, 'Build', tester)!
  const post = reporter(ticket, stop.signal, 'Build', lead, 'Lead')
  for (let i = 1; i <= 12; i++) post('finding', 'Observation ' + i)
  assert.equal(maya.notify!(), 'general')
  post('handoff', 'Check the revised flow.', 'Maya')
  assert.equal(maya.notify!(), 'direct')
  const first = maya.read!('first')
  assert.equal(first.messages.at(-1)?.message, 'Check the revised flow.')
  assert.equal(first.messages.length, 8)
  assert.equal(first.more, true)
  assert.deepEqual(maya.read!('first'), first)
  assert.equal(jamie.read!('first').messages.at(-1)?.message, 'Observation 8')
  post('finding', '@Maya the form has changed again.')
  assert.equal(maya.notify!(), 'direct')
  const last = maya.read!('last')
  assert.deepEqual(
    last.messages.map((m) => m.message),
    [
      'Observation 8',
      'Observation 9',
      'Observation 10',
      'Observation 11',
      'Observation 12',
      '@Maya the form has changed again.',
    ],
  )
  assert.equal(last.more, false)
  assert.deepEqual(maya.read!('empty').messages, [])

  // A worker can also check in before the next shell-tool notification.
  for (let i = 1; i <= 9; i++) post('finding', 'New observation ' + i)
  post('finding', '@Maya what changed?')
  assert.equal(maya.read!('proactive').messages.at(-1)?.message, '@Maya what changed?')
  assert.equal(maya.notify!(), false)
  assert.equal(maya.read!('rest').messages.length, 2)
})

test('each teammate drains bursts independently and a replay cannot consume the next page', () => {
  const ticket = issue()
  const stop = new AbortController()
  const a = workConversation(ticket, stop.signal, 'Build', engineer)!.read!
  const b = workConversation(ticket, stop.signal, 'Build', tester)!.read!
  const post = reporter(ticket, stop.signal, 'Build', lead, 'Lead')
  for (let n = 1; n <= 11; n++) post('finding', 'Observation ' + n)
  const first = a('1')
  assert.equal(first.more, true)
  assert.equal(first.messages.length, 8)
  assert.deepEqual(a('1'), first)
  assert.deepEqual(b('1'), first)
  assert.equal(a('2').messages.length, 3)
  assert.deepEqual(a('3'), { messages: [], more: false })
  post('action', 'Running a check')
  assert.deepEqual(a('4').messages, [])
  ticket.boardIssue = 'ISS-9'
  assert.deepEqual(b('2').messages, [])
  assert.deepEqual(a('1').messages, [])
})

test('teammates can respond by name without a script, duplicate delivery or implicit approval', () => {
  const ticket = issue()
  client(ticket, engineer).say('TEAM: I would keep the draft if a retry times out.')
  const room = workConversation(ticket, new AbortController().signal, 'QA', tester)!
  const send = room.chat!
  assert.deepEqual(send('a', { to: 'Maya', message: '👍' }), { sent: true })
  assert.deepEqual(send('a', { to: 'Maya', message: '👍' }), { sent: true })
  assert.deepEqual(
    send('b', { to: 'Maya', message: 'I agree, the server might already have saved it.' }),
    { sent: true },
  )
  assert.deepEqual(
    ticket.worklog!.map((r) => r.kind),
    ['finding', 'reaction', 'reply'],
  )
  assert.equal(ticket.approval, undefined)
  assert.equal(ticket.phase, 'building')
  room.close()
  assert.deepEqual(send('a', {}), { unavailable: true })
})

test('only fresh work or direct answers notify an active worker once until the next real read', () => {
  const ticket = issue()
  const stop = new AbortController()
  const maya = workConversation(ticket, stop.signal, 'Build', engineer)!
  const qa = workConversation(ticket, stop.signal, 'QA', tester)!
  const say = reporter(ticket, stop.signal, 'Build', engineer, 'Builder')
  const publish = reporter(ticket, stop.signal, 'QA', tester, 'Tester')
  say('finding', 'The first response timed out.')
  assert.equal(maya.notify!(), false)
  assert.equal(qa.notify!(), 'general')
  say('finding', 'The second response arrived.')
  assert.equal(qa.notify!(), false)
  assert.equal(qa.read!('a').messages.length, 2)
  qa.receive('TEAM REACTION ticket-one/1: 👀')
  assert.equal(maya.notify!(), false)
  qa.receive('TEAM REPLY ticket-one/1: I can reproduce it on mobile.')
  assert.equal(maya.notify!(), 'direct')
  assert.equal(maya.read!('b').messages[0].responses?.length, 2)
  publish('action', 'Running checks')
  assert.equal(maya.notify!(), false)
  publish('finding', 'The form lost focus.')
  assert.equal(maya.notify!(), 'general')
  maya.read!('b')
  assert.equal(maya.notify!(), false)
  assert.equal(maya.read!('c').messages.length, 1)
  const blind = workConversation(ticket, stop.signal, 'Build', engineer, true)
  assert.equal(blind?.notify, undefined)
  publish('handoff', 'Please fix the lost focus.')
  stop.abort()
  assert.equal(maya.notify!(), false)
})

test('scrollback preserves unread work, replay, and the newest target for a name', () => {
  const ticket = issue()
  const stop = new AbortController()
  const post = reporter(ticket, stop.signal, 'Build', engineer, 'Builder')
  for (let n = 1; n <= 19; n++) post('finding', 'Observation ' + n)
  const room = workConversation(ticket, stop.signal, 'QA', tester)!
  const chat = room.chat!
  assert.match(room.prompt, /hasEarlier/)
  assert.doesNotMatch(room.prompt, /Observation 11"/)
  post('finding', 'Unseen')
  assert.equal(room.notify!(), 'general')
  const page = chat('older', { earlier: true })
  assert.ok('messages' in page)
  assert.deepEqual(
    page.messages.map((m) => m.message),
    Array.from({ length: 8 }, (_, i) => 'Observation ' + (i + 4)),
  )
  assert.deepEqual(chat('older', { earlier: true }), page)
  assert.equal(room.notify!(), false)
  assert.deepEqual(chat('bad', { earlier: true, to: 'Maya', message: '👍' }), { sent: false })
  const last = chat('oldest', { earlier: true })
  assert.ok('messages' in last)
  assert.equal(last.messages.length, 3)
  assert.equal('hasEarlier' in last, false)
  const receipt = chat('reply', { to: 'Maya', message: '👍' })
  assert.ok('unread' in receipt && receipt.sent)
  assert.equal(receipt.unread?.messages[0].message, 'Unseen')
  assert.equal(ticket.worklog!.at(-1)!.replyTo, 19)
  assert.deepEqual(chat('explicit', { to: 'ticket-one/2', message: 'I can reproduce this.' }), {
    sent: true,
  })
  assert.equal(ticket.worklog!.at(-1)!.replyTo, 2)
  assert.deepEqual(room.read!('catchup').messages, [])
  ticket.boardIssue = 'ISS-9'
  assert.deepEqual(chat('older', { earlier: true }), { unavailable: true })
})

test('a returning builder can recall their prior observations without replying to themselves', () => {
  const ticket = issue()
  const stop = new AbortController()
  const post = reporter(ticket, stop.signal, 'Build', engineer, 'Builder')
  post('finding', 'The refresh returned late.')
  const room = workConversation(ticket, stop.signal, 'Build', engineer)!
  assert.match(room.prompt, /The refresh returned late/)
  assert.deepEqual(room.chat!('self', { to: 'Maya', message: '👍' }), { sent: false })
  post('finding', 'The count is correct.')
  assert.equal(room.notify!(), false)
  assert.deepEqual(room.read!('live').messages, [])
  assert.equal(workConversation(ticket, stop.signal, 'Build', ticket.crew!.reviewers[0]), undefined)
})

test('a teammate can answer a reply and react to the follow-up without starting a new thread', () => {
  const ticket = issue()
  const signal = new AbortController().signal
  const maya = workConversation(ticket, signal, 'Build', engineer)!
  const jamie = workConversation(ticket, signal, 'Build', tester)!
  reporter(
    ticket,
    signal,
    'Build',
    engineer,
    'Builder',
  )('finding', 'The configured workspace starts in comparison mode.')
  jamie.read!('1')
  assert.deepEqual(
    jamie.chat!('2', { to: 'Maya', message: 'Does this also happen without saved settings?' }),
    { sent: true },
  )
  const update = maya.read!('browser:1')
  assert.equal(update.messages[0].responses?.[0].target, 'ticket-one/2')
  assert.deepEqual(maya.read!('browser:1'), update)
  assert.equal(maya.read!('chat:1').messages.length, 0)
  assert.deepEqual(
    maya.chat!('2', { to: 'Jamie', message: 'Only with saved settings. I added a regression.' }),
    { sent: true },
  )
  assert.equal(jamie.notify!(), 'direct')
  assert.equal(jamie.read!('3').messages[0].responses?.[0].target, 'ticket-one/3')
  assert.deepEqual(jamie.chat!('4', { to: 'Maya', message: '👍' }), { sent: true })
  assert.equal(maya.notify!(), false)
  const { anchor } = issueChannels('app', [], [ticket]).get('iss-4')!
  const messages = workMessages(ticket, anchor)
  assert.deepEqual(
    messages.map((m) => m.original?.seq),
    [undefined, 1, 2],
  )
  assert.equal(messages[2].reactions?.[0].body, '👍')
  assert.equal(ticket.phase, 'building')
  assert.equal(workConversation(ticket, signal, 'Build', tester, true), undefined)
  ticket.worklog!.shift()
  assert.deepEqual(workMessages(ticket, anchor), [])
  assert.deepEqual(maya.chat!('5', { to: 'Jamie', message: '👍' }), { sent: false })
})

test('retention protects the conversation being answered and retires its descendants together', () => {
  const ticket = issue()
  const signal = new AbortController().signal
  const publish = reporter(ticket, signal, 'Build', engineer, 'Builder')
  publish('finding', 'A')
  const jamie = workConversation(ticket, signal, 'Build', tester)!
  jamie.chat!('reply', { to: 'Maya', message: 'B' })
  const maya = workConversation(ticket, signal, 'Build', engineer)!
  for (let i = 0; i < 158; i++) publish('finding', 'Later ' + i)
  assert.deepEqual(maya.chat!('answer', { to: 'Jamie', message: 'C' }), { sent: true })
  assert.equal(ticket.worklog!.length, 160)
  assert.equal(ticket.worklog![0].text, 'A')
  publish('finding', 'New conversation')
  assert.ok(ticket.worklog!.every((r) => r.replyTo === undefined && r.seq > 2))
})

test('native sends carry unread messages without retargeting, prompt syntax or turn quotas', () => {
  const ticket = issue()
  const signal = new AbortController().signal
  const maya = workConversation(ticket, signal, 'Build', engineer)!
  const jamie = workConversation(ticket, signal, 'Build', tester)!
  const send = jamie.chat!
  assert.doesNotMatch(maya.prompt, /TEAM @|TEAM:/)
  maya.chat!('a', { message: 'The draft was missing.' })
  const first = send('one', { message: 'Testing at 320px.' })
  assert.ok('unread' in first)
  assert.equal(first.unread?.messages[0].message, 'The draft was missing.')
  maya.chat!('b', { message: 'Only when two desks are open.' })
  assert.deepEqual(send('one', { message: 'Testing at 320px.' }), first)
  const response = send('two', { to: 'Maya', message: '👀' })
  assert.ok('unread' in response)
  assert.equal(response.unread?.messages[0].message, 'Only when two desks are open.')
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 1)
  assert.deepEqual(send('three', { to: 'Maya', message: '👍' }), { sent: true })
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 3)
  assert.deepEqual(send('four', { to: 'Maya', message: 'Confirmed.' }), { sent: true })
  assert.deepEqual(send('five', { to: 'Maya', message: 'Also at desktop width.' }), { sent: true })
  assert.deepEqual(send('six', { to: 'Maya', message: 'Confirmed.' }), { sent: false })
  assert.deepEqual(send('seven', { message: 'See /private/var/example' }), { sent: false })
  assert.deepEqual(send('eight', { to: 123, message: 'Wrong recipient' }), { sent: false })
  const { anchor } = issueChannels('app', [], [ticket]).get('iss-4')!
  const posts = workMessages(ticket, anchor)
  assert.equal(posts.filter((m) => m.reactions?.length).length, 2)
  assert.equal(posts.filter((m) => m.original?.seq === 3).length, 2)
})

test('issue workers see and answer new human messages in the same public room only', () => {
  const repo = 'local/project'
  const ticket = issue()
  const post = (body: string, patch: Partial<TeamPost> = {}): TeamPost => ({
    id: randomUUID(),
    repo,
    author: 'You',
    channel: 'iss-4',
    body,
    created: Date.now(),
    ...patch,
  })
  const first = post('The updated draft still looks wrong.')
  const posts = [
    first,
    post('Private', { channel: '@qa' }),
    post('Local note', { localOnly: true }),
    post('Foreign', { repo: 'other' }),
    post('Thread', { parent: first.id }),
    post('Unrelated', { channel: 'general' }),
  ]
  const source = issuePeople(
    repo,
    ticket,
    () => posts,
    () => undefined,
  )
  const signal = new AbortController().signal
  const builder = workConversation(ticket, signal, 'Build', engineer, false, undefined, source)!
  assert.match(builder.prompt, /updated draft/)
  assert.doesNotMatch(builder.prompt, /Private|Foreign|Thread|Unrelated|Local note/)
  const anonymous = workConversation(ticket, signal, 'Build', tester, true, undefined, source)
  assert.equal(anonymous, undefined)
  const second = post('It happens when I use another window.')
  posts.push(second)
  source(true)
  assert.equal(builder.notify!(), 'human')
  assert.equal(builder.notify!(), false)
  const answer = builder.chat!('ack', { to: 'You', message: '👀' })
  assert.ok('unread' in answer && answer.sent)
  assert.deepEqual(
    answer.unread?.messages.map((m) => m.message),
    [second.body],
  )
  assert.equal(ticket.worklog![0].humanReaction?.post, first.id)
  assert.deepEqual(builder.chat!('ack', { to: 'You', message: '👀' }), answer)
  assert.deepEqual(
    builder.chat!('reply', { to: 'You', message: 'I can reproduce this with two windows.' }),
    { sent: true },
  )
  assert.equal(ticket.worklog![1].to, 'You')
  assert.equal(ticket.approval, undefined)
  const rooms = issueChannels(repo, posts, [ticket])
  const feed = () => humanChat(repo, posts, [], rooms)
  assert.deepEqual(feed().reactions.get(first), [
    { agent: engineer.id, author: 'Maya', body: '👀' },
  ])
  assert.equal(workMessages(ticket, rooms.get('iss-4')!.anchor).length, 1)
  first.body = 'Changed'
  assert.equal(feed().reactions.size, 0)
  posts.pop()
  const stale = builder.chat!('late', { to: 'You', message: '👍' })
  assert.ok('sent' in stale && !stale.sent)
  assert.equal(ticket.worklog!.length, 2)
})

test('a board-linked room avoids a manually named channel and cannot follow a replaced board link', () => {
  const repo = 'project'
  const ticket = issue()
  delete ticket.boardIssue
  ticket.origins = [
    { kind: 'team', thread: { channel: 'general', messages: [] } },
  ] as unknown as Ticket['origins']
  const post: TeamPost = {
    repo,
    channel: 'iss-4',
    author: 'You',
    body: 'Do not read this',
    id: randomUUID(),
    created: 1,
  }
  const posts = [
    post,
    { ...post, author: 'Factory', body: 'Channel created', id: randomUUID() },
    { ...post, channel: 'iss-4-work', body: 'Check on mobile', id: randomUUID() },
  ]
  const links = [{ id: 'ISS-4', ticket: ticket.id }]
  const source = issuePeople(
    repo,
    ticket,
    () => posts,
    () => ({ project: repo, links }),
  )
  const room = workConversation(
    ticket,
    new AbortController().signal,
    'Build',
    engineer,
    false,
    undefined,
    source,
  )!
  assert.match(room.prompt, /Check on mobile/)
  assert.doesNotMatch(room.prompt, /Do not read this/)
  links.length = 0
  assert.deepEqual(room.chat!('later', { to: 'You', message: '👍' }), { sent: false })
  assert.equal(ticket.worklog!.length, 0)
})

test('ordinary public follow-ups reach issue workers without exposing selected context', () => {
  const ticket = issue()
  const sent: TeamPost = {
    repo: 'local/p',
    id: randomUUID(),
    created: Date.now(),
    channel: 'iss-4',
    author: 'You',
    body: 'Only on the second screen',
    channelMode: 'conversation',
    contextIds: ['private-id'],
  }
  const source = issuePeople(
    sent.repo,
    ticket,
    () => [sent],
    () => undefined,
  )
  const channel = workConversation(
    ticket,
    new AbortController().signal,
    'Build',
    engineer,
    false,
    undefined,
    source,
  )
  assert.match(channel!.prompt, /second screen/)
  assert.doesNotMatch(channel!.prompt, /private-id/)
})

test('new worker reconnects to an older relevant decision without exposing it to a ballot', () => {
  const ticket = issue()
  ticket.title = 'Mobile inventory handoff'
  const write = reporter(ticket, new AbortController().signal, 'Build', engineer, 'Builder')
  write('finding', 'The inventory handoff must identify the owner.')
  for (let i = 0; i < 12; i++) write('finding', 'Dialog layout ' + i)
  const room = workConversation(ticket, new AbortController().signal, 'Build', tester)!
  assert.match(room.prompt, /identify the owner/)
  assert.match(room.prompt, /Dialog layout 11/)
  assert.deepEqual(
    room.chat!('reply', { to: 'ticket-one/1', message: 'Is the owner missing on mobile too?' }),
    { sent: true },
  )
  assert.equal(
    workConversation(ticket, new AbortController().signal, 'Build', ticket.crew!.reviewers[0]),
    undefined,
  )
})

test('a direct request breaks through unread general chatter once per worker', () => {
  const ticket = issue()
  const signal = new AbortController().signal
  const worker = workConversation(ticket, signal, 'Build', engineer)!
  const say = reporter(ticket, signal, 'Build', engineer, 'Builder')
  const manager = reporter(ticket, signal, 'Build', lead, 'Lead')
  say('finding', 'The price is rounded twice.')
  const other = workConversation(ticket, signal, 'Build', lead)!
  manager('finding', 'The menu looks correct.')
  assert.equal(worker.notify!(), 'general')
  manager('handoff', 'Please check the menu again.', 'Jamie')
  assert.equal(worker.notify!(), false)
  other.receive('TEAM REPLY ticket-one/1: Does this also affect discounts?')
  manager('finding', 'The other menu also looks correct.')
  assert.equal(worker.notify!(), 'direct')
  manager('handoff', 'Can you check the sale price?', 'Maya')
  assert.equal(worker.notify!(), false)
  const receipt = worker.read!('fresh')
  assert.match(JSON.stringify(receipt), /also affect discounts/)
  manager('finding', 'The footer works.')
  assert.equal(worker.notify!(), 'general')
  assert.deepEqual(worker.read!('fresh'), receipt)
  manager('handoff', 'Please verify both cases.', 'Jamie and Maya')
  assert.equal(worker.notify!(), 'direct')
  assert.equal(worker.notify!(), false)
  worker.read!('again')
  manager('finding', '@Maya did you see the second case?')
  assert.equal(worker.notify!(), 'direct')
  assert.equal(worker.notify!(), false)
})

test('a worker gets a direct ping inside a reply to someone else, once, with a reaction target', () => {
  const ticket = issue()
  const stop = new AbortController()
  const manager = workConversation(ticket, stop.signal, 'Build', lead)!
  const blind = workConversation(ticket, stop.signal, 'QA', ticket.crew!.reviewers[0], true)
  const qa = workConversation(ticket, stop.signal, 'QA', tester)!
  reporter(
    ticket,
    stop.signal,
    'Build',
    engineer,
    'Builder',
  )('finding', 'The next tap opens a second copy.')
  manager.read!('before')
  qa.read!('context')
  qa.chat!('reply', { to: 'Maya', message: '@Ben could you check the scope?' })
  assert.equal(manager.notify!(), 'direct')
  assert.equal(manager.notify!(), false)
  assert.equal(blind, undefined)
  const ping = manager.read!('ping').messages[0].responses![0]
  assert.equal(ping.target, 'ticket-one/2')
  assert.deepEqual(manager.chat!('ack', { to: ping.target, message: '👀' }), { sent: true })
  assert.equal(ticket.worklog!.at(-1)?.replyTo, 2)
  assert.equal(qa.notify!(), false)
})
