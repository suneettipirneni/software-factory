import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Ticket, WorkUpdate } from '../shared/production/contracts.ts'
import type { TeamUpdate } from '../shared/teamUpdate.ts'
import type { Task } from '../src/tasks/types.ts'
import { buildFeed, notices } from '../src/team/feed.ts'
import { projectChat } from '../src/team/projectChat.ts'
import { editPost } from '../src/team/replyStatus.ts'
import type { TeamPost } from '../shared/contracts.ts'
import { workMessages } from '../src/team/workMessages.ts'

const root = {
  repo: 'app',
  channel: 'engineering',
  id: 'topic',
  author: 'You',
  body: 'Check retries',
  created: 1,
}
function session(id: number, author: string, kind: TeamUpdate['kind'], body: string): Task {
  const update: TeamUpdate = {
    source: id,
    job: 'job-' + id,
    author,
    repo: root.repo,
    id: 'note-' + id,
    created: id + 1,
    kind,
    body,
    replyTo: id > 1 ? 'note-1' : undefined,
  }
  return {
    id,
    job: update.job,
    profile: author,
    repo: root.repo,
    source: 'Codex',
    agent: 'Codex',
    title: 'Check retries',
    branch: 'main',
    seconds: 0,
    stage: 'Building',
    following: true,
    entries: [{ kind: 'status', text: body, teamUpdate: update }],
  }
}
const first = session(1, 'Lee', 'finding', 'Retry refunded twice')
const reaction = session(2, 'Ari', 'reaction', '👍')
const social = session(3, 'Jo', 'social', 'Good catch with the retry!')
test('a delayed second acknowledge leaves the original clear after removal and preserves another room', () => {
  const elsewhere = { ...root, id: 'other', channel: 'product' }
  let posts: TeamPost[] = [root, elsewhere]
  const add = () => editPost(posts, root, { reaction: true })
  posts = add()
  posts = add()
  posts = editPost(posts, elsewhere, { pinned: true })
  posts = editPost(posts, posts[0], { reaction: false })
  posts = add()
  assert.deepEqual(posts, [
    { ...root, reaction: false },
    { ...elsewhere, pinned: true },
  ])
})
test('a work reply addressed to a teammate stays quiet while a targeted operator blocker still alerts', () => {
  const reply = session(2, 'Jo', 'finding', 'The second tap saved twice here too.')
  const blocker = session(3, 'Ari', 'blocker', 'Which behavior should we keep?')
  assert.deepEqual(
    notices(feed([first, reply, blocker]))
      .filter((p) => p.reply)
      .map((p) => p.body)
      .sort(),
    ['Retry refunded twice', 'Which behavior should we keep?'],
  )
})
function feed(tasks: Task[], channel = root.channel) {
  const assignments = tasks.map(({ id }) => ({
    ...root,
    channel: id === 1 ? root.channel : channel,
    id: 'assignment-' + id,
    parent: root.id,
    task: id,
    assignment: true,
  }))
  return buildFeed(root.repo, [root, ...assignments], tasks, [])
}
test('Team replay attaches emoji to the original and leaves a quiet social reply in the conversation', () => {
  const rows = feed([
    social,
    { ...reaction, entries: [...reaction.entries, ...reaction.entries] },
    first,
  ])
  assert.deepEqual(
    feed([first, reaction, social]).filter((p) => p.reply),
    rows.filter((p) => p.reply),
  )
  const [finding, answer] = rows.filter((p) => p.reply)
  assert.deepEqual(finding.reactions, [{ author: 'Ari', body: '👍' }])
  assert.equal(answer.author, 'Jo')
  assert.equal(projectChat(root.repo, rows).quotes.get(answer), finding)
  assert.deepEqual(
    notices(rows).filter((p) => p.reply),
    [finding],
  )
})
test('A conversational note cannot supersede a blocker or cross a room, job or author boundary', () => {
  const blocker = session(2, 'Ari', 'blocker', 'Check the totals?').entries[0]
  blocker.teamUpdate!.id = 'pending'
  const rows = feed([first, { ...reaction, entries: [blocker, ...reaction.entries] }])
  const pending = rows.find((p) => p.body === blocker.text)
  assert.equal(pending?.reply?.type === 'note' && pending.reply.state, 'current')
  for (const invalid of [
    feed([first, reaction, social], 'other'),
    feed([first, session(2, 'Lee', 'social', 'Thanks')]),
    feed([first, { ...reaction, job: 'resumed', base: 1 }]),
    feed([{ ...first, job: 'resumed', base: 1 }, reaction, social]),
    feed([session(1, 'Lee', 'blocker', 'Can I proceed?'), reaction, social]),
  ]) {
    assert.equal(
      invalid.some((p) => p.reactions || (p.author === 'Jo' && p.reply) || p.body === 'Thanks'),
      false,
    )
  }
})
test('Issue replies retain their exact target through filters, terminal states and replay', () => {
  function event(seq: number, name: string, kind: WorkUpdate['kind'], text: string): WorkUpdate {
    return {
      seq,
      at: seq,
      name,
      agent: name,
      stage: 'Build',
      role: 'Engineer',
      kind,
      text,
      replyTo: seq > 1 ? 1 : undefined,
    }
  }
  const finding = event(1, 'Lee', 'finding', 'Retry refunded twice')
  const emoji = event(2, 'Ari', 'reaction', '👍')
  const reply = event(3, 'Jo', 'reply', 'I reproduced the duplicate.')
  const aside = event(4, 'Sam', 'social', 'Good catch with the retry!')
  const ticket: Ticket = {
    id: 'issue',
    base: 'a'.repeat(40),
    title: 'Refund once',
    source: 'Chat',
    sources: ['Chat'],
    verify: 'node --test',
    claim: 'Refund once',
    goal: 'Reliable',
    principle: 'Correct',
    models: ['a', 'b', 'c', 'd'],
    phase: 'building',
    worklog: [finding, emoji, reply, aside],
  }
  for (const phase of ['building', 'cancelled', 'decision'] as const) {
    ticket.phase = phase
    const rows = workMessages(ticket, root)
    assert.deepEqual(
      rows.map((p) => p.author),
      ['Lee', 'Jo', 'Sam'],
    )
    assert.deepEqual(rows[0].reactions, [{ agent: 'Ari', author: 'Ari', body: '👍' }])
    assert.equal(rows[1].original, finding)
    assert.equal(
      workMessages(ticket, root, { ticket: 'issue', agent: 'Sam', details: true })[0].original,
      finding,
    )
  }
  const duplicate = { ...finding, seq: 5, at: 10 }
  const sameName = { ...emoji, seq: 6, replyTo: 5, name: 'Lee' }
  const repeated = workMessages(
    {
      ...ticket,
      worklog: [finding, duplicate, sameName, { ...sameName, seq: 7, agent: 'Jo' }],
    },
    root,
  )
  assert.deepEqual(
    repeated.map((row) => row.reactions?.length),
    [undefined, 2],
  )
  for (const worklog of [
    [emoji, reply, aside],
    [finding, finding, reply],
    [finding, { ...emoji, agent: 'Lee' }],
    [finding, { ...aside, replyTo: 4 }],
  ]) {
    const rows = workMessages({ ...ticket, worklog }, root)
    assert.equal(
      rows.some((p) => p.reactions || p.original),
      false,
    )
  }
})

test('moving one assignment cannot rehome a substantive reply without its original', () => {
  const response = session(2, 'Jamie', 'finding', 'I reproduced that private detail.')
  assert.ok(feed([first, response]).some((p) => p.reply && p.body.includes('private detail')))
  assert.ok(!feed([first, response], 'other').some((p) => p.body.includes('private detail')))
})
