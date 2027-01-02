import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { qaSessions } from '../server/production/qaSession.ts'
import { reporter, workConversation } from '../server/production/activity.ts'
import type { Ticket } from '../shared/production/contracts.ts'

function setup() {
  const builder = { id: 'a', name: 'Ari', role: 'Builder' as const, expertise: [] }
  const qa = { id: 'b', name: 'Dee', role: 'Lead' as const, expertise: [] }
  const ticket = {
    id: randomUUID(),
    title: 'Visual review',
    claim: 'Check the interface',
    source: 'team',
    sources: ['team'],
    verify: 'pnpm test',
    goal: 'Review app',
    principle: 'Test',
    models: ['one', 'two', 'three', 'four'],
    base: 'a'.repeat(40),
    conversational: true,
    phase: 'building',
    startRevision: 1,
    crew: { builders: [builder], reviewers: [], quality: qa },
  } as Ticket
  const sessions = qaSessions('local/test')
  const stop = new AbortController()
  const share = reporter(ticket, stop.signal, 'Build', builder, 'Builder')
  const frame = {
    image: 'privatePixels',
    width: 320,
    height: 800,
    actions: ['never copy'],
    candidate: 0 as const,
    live: true,
  }
  sessions.screens.bind(ticket, (agent) =>
    agent === builder.id ? { frame, comparison: true } : undefined,
  )
  return { ticket, qa, sessions, share, frame, stop }
}
test('a public finding freezes the inspected pixels, fetched separately and bound to the original issue', () => {
  const { ticket, sessions, share, frame } = setup()
  share('action', 'Inspecting')
  assert.equal(sessions.screens.list(ticket).length, 0)
  share('finding', 'The new toolbar fits.')
  share('finding', 'Another note on that screen.')
  frame.image = 'otherPixels'
  const cards = sessions.screens.list(ticket)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].seq, 2)
  assert.doesNotMatch(JSON.stringify([cards, ticket]), /Pixels|never copy/)
  const request = { id: ticket.id, run: cards[0].run, project: 'local/test' }
  assert.equal(sessions.read(request, () => ticket).image, 'privatePixels')
  assert.throws(() => sessions.read({ ...request, project: 'local/other' }, () => ticket))
  assert.throws(() => sessions.read({ ...request, id: randomUUID() }, () => undefined))
  assert.throws(() => sessions.read(request, () => ({ ...ticket, id: randomUUID() })))
  ticket.worklog![1].text = 'Changed'
  assert.throws(() => sessions.read(request, () => ticket))
})
test('only currently visible, offered images can be opened by the QA manager, never blind reviewers', () => {
  const { ticket, sessions, qa, share, stop } = setup()
  share('finding', 'The new toolbar fits.')
  const reader = workConversation(ticket, stop.signal, 'QA', qa)!
  assert.match(reader.prompt, /screenshot":true/)
  assert.doesNotMatch(reader.prompt, /privatePixels/)
  const view = ticket.id + '/1'
  assert.deepEqual(reader.chat!('view', { view }), { screenshot: 'privatePixels' })
  assert.deepEqual(reader.chat!('wrong', { view: 'other/1' }), { unavailable: true })
  assert.equal(workConversation(ticket, stop.signal, 'QA', qa, true)?.chat, undefined)
  sessions.clear()
  assert.deepEqual(reader.chat!('expired', { view }), { unavailable: true })
  reader.close()
  assert.deepEqual(reader.chat!('closed', { view }), { unavailable: true })
})
test('the runtime limits image memory, ignores ended previews and never publishes aborted findings', () => {
  const { ticket, sessions, share, frame, stop } = setup()
  for (let i = 0; i < 22; i++) {
    frame.image = 'pixels' + i
    share('finding', 'View ' + i)
  }
  assert.equal(sessions.screens.list(ticket).length, 16)
  frame.live = false
  frame.image = 'stale'
  share('finding', 'No longer open.')
  assert.equal(sessions.screens.list(ticket).at(-1)?.seq, 22)
  stop.abort()
  share('finding', 'Cancelled.')
  assert.equal(ticket.worklog?.length, 23)
})

test('viewed frames group between actions without adding posts, and link only the relevant image to a finding', async () => {
  const { ticket, sessions, share, frame, qa, stop } = setup()
  const { workMessages } = await import('../src/team/workMessages.ts')
  share('action', 'Opened dialog')
  const view = () => sessions.screens.viewed(ticket, 'a')
  view()
  view()
  frame.image = 'second'
  view()
  share('finding', 'The menu is clipped.')
  const reader = workConversation(ticket, stop.signal, 'QA', qa)!
  assert.deepEqual(reader.chat!('view', { view: ticket.id + '/2' }), { screenshot: 'second' })
  share('action', 'Checked focus')
  frame.image = 'third'
  view()
  const screens = sessions.screens.list(ticket)
  assert.equal(screens.length, 3)
  assert.equal(screens[0].seq, screens[1].seq)
  assert.notEqual(screens[1].seq, screens[2].seq)
  assert.equal(ticket.worklog!.length, 3)
  assert.equal(
    workMessages({ ...ticket, screens }, {} as never).filter((m) => m.activity.seq < 0).length,
    2,
  )
  ticket.worklog!.shift()
  assert.equal(sessions.screens.list(ticket).length, 1)
  reader.close()
})

test('a QA finding lets only its assigned engineer inspect that version, and reassignment revokes the read', () => {
  const { ticket, qa, sessions, frame, stop } = setup()
  const first = ticket.crew!.builders[0]!
  const second = { ...first, id: 'other', name: 'Rob' }
  ticket.crew!.builders = [first, second]
  sessions.screens.bind(ticket, (agent) =>
    agent === qa.id ? { frame, comparison: true } : undefined,
  )
  const report = reporter(ticket, stop.signal, 'QA', qa, 'Lead')
  report('finding', 'The input is clipped on a phone.')
  const view = ticket.id + '/1'
  const assigned = workConversation(ticket, stop.signal, 'Build', first)!
  const peer = workConversation(ticket, stop.signal, 'Build', second)!
  assert.match(assigned.prompt, /screenshot":true/)
  assert.doesNotMatch(peer.prompt, /screenshot":true/)
  assert.deepEqual(assigned.chat!('a', { view }), { screenshot: frame.image })
  assert.deepEqual(peer.chat!('b', { view }), { unavailable: true })
  ticket.crew!.builders = [second, first]
  assert.deepEqual(assigned.chat!('c', { view }), { unavailable: true })
  assert.deepEqual(peer.chat!('d', { view }), { unavailable: true })
  assigned.close()
  peer.close()
})
