import { teammateMentions } from '../shared/teammateMentions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { teamPost, type TeamPost } from '../shared/contracts.ts'
import { legacyLibrary, openLibrary } from '../src/workspace/agentProfiles.ts'
import type { Task } from '../src/tasks/types.ts'
import { groupPlan, roomIntent } from '../src/team/groupChat.ts'
import { channelHistory } from '../src/team/channelHistory.ts'
import { discussionLinks } from '../src/team/discussionQuotes.ts'
import { checkpoint, restoreTurn, replyPost } from '../src/team/recovery.ts'
import { turnRequest, transitionDiscussion, type DiscussionTurn } from '../src/team/discussion.ts'
import { silent } from '../src/team/groupExchange.ts'

const root: TeamPost = {
  repo: 'web',
  id: 'topic',
  author: 'You',
  body: 'Hey team, mobile, backend and QA thoughts?',
  channel: 'general',
  created: 1,
  channelMode: 'group',
}
const roster = openLibrary(undefined, 'test')
test('natural room questions consider project specialties and leave acknowledgements and explicit recipients alone', () => {
  for (const msg of [
    'Hey folks, what should we do?',
    'Anyone know why?',
    'Any thoughts on this?',
    'yo team can you weigh in',
    '@here help',
    '@channel, quick question',
    '@everyone thoughts?',
  ])
    assert.equal(roomIntent(msg), 'group', msg)
  for (const msg of [
    'Thanks',
    '@here thanks all, that answered it!',
    '@Lex any thoughts?',
    '> hey team',
    'Check status',
    'Hey team, please build the dashboard',
    'Team chat is broken',
    'Anyone can sign in',
    'I don’t need a second opinion',
    'Hey team, just one reply please',
    'All good',
    'what have we talked about?',
  ])
    assert.notEqual(roomIntent(msg), 'group', msg)
  assert.equal(roomIntent('@here thanks all, that answered it!'), 'quiet')
  assert.equal(roomIntent('No reply needed.'), 'quiet')
  assert.equal(groupPlan('web', 'engineering', root.body, roster)?.askedIn, 'engineering')
  assert.equal(groupPlan('web', '@build', root.body, roster), undefined)
  const plan = groupPlan('web', 'general', root.body, roster)
  assert.ok(plan)
  assert.deepEqual(plan.speakers.map((s) => s.agent.id).sort(), [
    'build-api',
    'build-mobile',
    'lead-quality',
  ])
  assert.ok(
    !groupPlan(
      'web',
      'general',
      root.body,
      roster.map((a) => ({ ...a, repo: 'other' })),
    ),
  )
  assert.equal(groupPlan('web', 'general', 'Hey team ideas?', legacyLibrary())?.speakers.length, 2)
})

function respond(turn: DiscussionTurn, text: string, posts: TeamPost[], tasks: Task[]) {
  const request = turnRequest(turn, posts, tasks)
  const task: Task = {
    ...request,
    id: tasks.length + 1,
    source: 'Codex',
    agent: 'Codex',
    outcome: 'completed',
    following: false,
    branch: 'main',
    seconds: 1,
    stage: 'Planning',
    job: crypto.randomUUID(),
    entries: [
      { kind: 'user', text: request.prompt },
      { kind: 'assistant', text },
    ],
  }
  const running = transitionDiscussion(
    { phase: 'starting', turn },
    { type: 'admitted', task, turn },
  )
  assert.equal(running.phase, 'running')
  const observed = { type: 'observed' as const, task, turn }
  assert.equal(transitionDiscussion(running, { ...observed, turn: { ...turn } }), running)
  const finished = transitionDiscussion(running, observed)
  if (!turn.turns || !silent(text, posts.at(-1)?.body))
    posts.push(teamPost.parse(replyPost(turn, task)))
  tasks.push(task)
  return finished
}

test('a silent middle participant preserves context and provenance after recovery, but a changed job stops the relay', () => {
  const plan = groupPlan('web', 'general', root.body, roster)!
  const state = transitionDiscussion(
    { phase: 'idle' },
    { type: 'start', root, plan: { ...plan, channelHistory: 'earlier verified fact' } },
  )
  assert.equal(state.phase, 'starting')
  const posts = [root]
  const tasks: Task[] = []
  const first = respond(
    { ...state.turn, attempt: crypto.randomUUID() },
    'Keep a local order ID',
    posts,
    tasks,
  )
  assert.equal(first.phase, 'starting')
  const second = respond({ ...first.turn, attempt: crypto.randomUUID() }, '[[pass]]', posts, tasks)
  assert.equal(second.phase, 'starting')
  const discussion = checkpoint(
    { ...second.turn, attempt: crypto.randomUUID() },
    { phase: 'paused' },
  )
  const third = restoreTurn(teamPost.parse({ ...root, discussion }))
  assert.ok(third)
  assert.equal(restoreTurn({ ...root, channel: 'other', discussion }), undefined)
  assert.throws(() => turnRequest(third, posts, [tasks[0], { ...tasks[1], following: true }]))
  assert.throws(() => turnRequest(third, posts, [...tasks, tasks[1]]))
  assert.throws(() => turnRequest(third, [root, { ...posts[1], body: 'changed' }], tasks))
  const end = respond(third, 'Simulate a reconnect', posts, tasks)
  assert.equal(end.phase, 'finished')
  assert.match(tasks[2].entries[0].text, /Keep a local order ID/)
  assert.match(tasks[2].entries[0].text, /earlier verified fact/)
  assert.equal(posts.length, 3)
  const relays = discussionLinks('web', posts, tasks)
  assert.equal(relays.finalReplies.size, 1)
  assert.equal(relays.parents.get(posts[2]), posts[1])
  assert.equal(relays.inline.size, 2)
  const history = channelHistory('web', 'general', posts, relays)!
  assert.match(history, /Keep a local order ID.*Simulate a reconnect/)
  assert.doesNotMatch(history, /pass/)
  assert.equal(channelHistory('web', 'engineering', posts, relays), undefined)
  assert.equal(channelHistory('other', 'general', posts, relays), undefined)
  assert.equal(channelHistory('web', 'general', posts, relays, root.id), undefined)
  assert.equal(channelHistory('web', 'general', posts, relays, 'missing'), undefined)
  const changed = discussionLinks('web', posts, [
    { ...tasks[0], access: 'workspace-write' },
    ...tasks.slice(1),
  ])
  assert.equal(channelHistory('web', 'general', posts, changed), undefined)
})

test('channel recaps preserve whole recent turns, escape pasted text and bound the checkpoint', () => {
  const rows: TeamPost[] = []
  const parents = new Map<TeamPost, TeamPost>()
  for (let i = 0; i < 20; i++) {
    const question = { ...root, id: 'q' + i, body: 'message ' + i + ' \n' + '🪴'.repeat(800) }
    const answer = { ...question, author: 'Lex', id: 'a' + i, body: 'reply ' + i }
    rows.push(question, answer)
    parents.set(answer, question)
  }
  const links = { parents, finalReplies: parents }
  const text = channelHistory('web', 'general', rows, links)!
  assert.ok(text.length <= 12000)
  const history = text.split('\n').map((line) => JSON.parse(line))
  assert.ok(history.length < 20 && history.length > 1)
  assert.equal(history.at(-1)[1].body, 'reply 19')
  assert.equal(history.at(-1)[0].clipped, true)
  assert.equal(history.at(-2)[1].body, 'reply 18')
  assert.equal(channelHistory('web', '@lex', rows, links), undefined)
})

test('an explicit follow-up recalls a distant decision and its correction without displacing the last two turns', () => {
  const posts: TeamPost[] = []
  const parents = new Map<TeamPost, TeamPost>()
  for (let i = 0; i < 50; i++) {
    const q = {
      ...root,
      id: 'q' + i,
      body:
        (i === 0 ? 'ISS-17 choose amber' : i === 3 ? 'ISS-17 correction, choose blue' : 'Other') +
        ' ' +
        '🪴'.repeat(700),
    }
    const a = { ...q, id: 'a' + i, author: 'Alex', body: 'Response ' + i }
    posts.push(q, a)
    parents.set(a, q)
  }
  const context = channelHistory(
    'web',
    'general',
    posts,
    { parents, finalReplies: parents },
    undefined,
    undefined,
    undefined,
    'What did we decide on ISS-17?',
  )!
  assert.ok(context.length <= 12000)
  assert.match(context, /choose amber.*correction, choose blue.*Response 48.*Response 49/s)
  assert.doesNotMatch(context, /Response 25/)
})

test('a standalone observation stays available without a previous answer or private context', () => {
  const post = {
    ...root,
    id: crypto.randomUUID(),
    body: 'Focus leaves the editor after discard',
    channelMode: undefined,
  }
  const links = { parents: new Map(), finalReplies: new Map() }
  const rows = [
    post,
    teamPost.parse({ ...post, id: crypto.randomUUID(), body: 'Local note', localOnly: true }),
    { ...post, id: crypto.randomUUID(), body: 'Do not include', channel: '@private' },
    { ...post, id: crypto.randomUUID(), body: 'Other thread', parent: 'missing' },
  ]
  const history = channelHistory('web', 'general', rows, links)!
  assert.match(history, /Focus leaves/)
  assert.doesNotMatch(history, /Do not include|Other thread|Local note/)
  assert.equal(channelHistory('web', 'general', [post, { ...post }], links), undefined)
})

test('group pings move a waiting specialist forward and preserve the actual chain across reload', () => {
  const plan = groupPlan(root.repo, root.channel, root.body, roster)!
  const [first, second, last] = plan.speakers
  const posts = [root]
  const tasks: Task[] = []
  const turn = { ...plan, root, turns: 0, attempt: crypto.randomUUID() }
  const next = respond(turn, '@' + last.agent.name + ', what breaks on a retry?', posts, tasks)
  assert.equal(next.phase, 'starting')
  assert.deepEqual(next.turn.speakers, [first, last, second])
  assert.deepEqual(plan.speakers, [first, second, last])
  const discussion = checkpoint({ ...next.turn, attempt: crypto.randomUUID() }, { phase: 'paused' })
  const restored = restoreTurn(teamPost.parse({ ...root, discussion }))!
  const request = turnRequest(restored, posts, tasks)
  assert.equal(request.profileId, last.agent.id)
  assert.match(request.prompt, /A teammate addressed you/)
  assert.equal(request.access, 'read-only')
  const following = respond(
    restored,
    '@' + first.agent.name + ', retries can double charge.',
    posts,
    tasks,
  )
  assert.equal(following.phase, 'starting')
  assert.equal(following.turn.speakers[2].agent.id, second.agent.id)
  const end = respond({ ...following.turn, attempt: crypto.randomUUID() }, '[[pass]]', posts, tasks)
  assert.equal(end.phase, 'finished')
  assert.equal(tasks.length, 3)
})

test('pings use unique full names in message order, ignoring code, quotes and package scopes', () => {
  const people = ['Ali', 'Ali Green', 'Sam', 'Sam', 'Ren'].map((name, index) => ({
    name,
    id: String(index),
  }))
  const text =
    '@Ali Green, @Sam x@Ren.com @Ren/tools \x60@Ren\x60\n> @Ren\n\x60\x60\x60js\n@Ren\n\x60\x60\x60\n@Ali and @Ali Green'
  assert.deepEqual(
    teammateMentions(text, people).map((p) => p.id),
    ['1', '0'],
  )
})

test('group invitations follow requested work and leave explicitly excluded specialties out', () => {
  const plan = groupPlan(
    'web',
    'general',
    'Team, thoughts on a backend API with no mobile app?',
    roster,
  )!
  const names = plan.speakers.map((s) => s.agent.id)
  assert.ok(names.includes('build-api'))
  assert.ok(!names.includes('build-mobile') && !names.includes('review-mobile'))
})
