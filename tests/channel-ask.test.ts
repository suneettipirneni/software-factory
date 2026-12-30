import assert from 'node:assert/strict'
import test from 'node:test'
import type { RecordItem, TeamPost } from '../shared/contracts.ts'
import type { Task } from '../src/tasks/types.ts'
import { discussionLinks, discussionQuotes } from '../src/team/discussionQuotes.ts'
import { channelAsk } from '../src/team/channelAsk.ts'
import { checkpoint, restoreTurn } from '../src/team/recovery.ts'
import { turnRequest, transitionDiscussion } from '../src/team/discussion.ts'

const agents: RecordItem[] = ['Lee', 'Lee Chen', 'Jo'].map((name, i) => ({
  id: 'agent-' + i,
  name,
  kind: 'Agents',
  repo: 'web',
  body: 'Keep it short',
}))
const ask = (body: string, profiles = agents) =>
  channelAsk('web', 'general', body, profiles, true, false)
test('only unambiguous leading profile chips can offer a turn', () => {
  for (const text of [
    '@Lee',
    '@Lee @Jo',
    'refer to @Lee',
    '@Lee2 ask',
    '`@Lee` ask',
    '> @Lee help',
  ])
    assert.equal(ask(text).phase, 'local')
  for (const text of ['@Lee @Missing help', '@Lee @Jo @Lee Chen help'])
    assert.equal(ask(text).phase, 'blocked')
  assert.equal(ask('@Lee help', [...agents, { ...agents[0], id: 'other' }]).phase, 'blocked')
  assert.equal(ask('@Lee help', [{ ...agents[0], repo: 'other' }]).phase, 'local')
  assert.equal(channelAsk('web', '@agent-1', '@Lee help', agents, true, false).phase, 'local')
  assert.equal(channelAsk('web', 'general', '@Lee help', agents, true, true).phase, 'blocked')
  const ready = ask('@Lee Chen, @Jo check with @Lee')
  assert.equal(ready.phase, 'ready')
  assert.deepEqual(
    ready.plan.speakers.map((s) => s.agent.name),
    ['Lee Chen', 'Jo'],
  )
})
test('a channel question stays bound to its destination through retry and never inherits DM history', () => {
  const root: TeamPost = {
    id: 'topic',
    repo: 'web',
    channel: 'general',
    author: 'You',
    body: '@Lee help',
    created: 2,
  }
  const ready = ask(root.body)
  assert.equal(ready.phase, 'ready')
  const turn = { ...ready.plan, turns: 0, root, attempt: crypto.randomUUID() }
  const progress = checkpoint(turn, { phase: 'uncertain' })
  const restored = restoreTurn({ ...root, discussion: progress })
  assert.ok(restored)
  assert.equal(restored.askedIn, 'general')
  assert.equal(restored.speakers[0].agent.effort, 'medium')
  const prior = { ...root, id: 'old', body: 'secret', created: 1 }
  const request = turnRequest(restored, [
    prior,
    { ...prior, id: 'discussion-old-job', task: 5, parent: 'old', author: 'Lee' },
    root,
  ])
  assert.equal(request.access, 'read-only')
  assert.ok(!request.prompt.includes('secret'))
  for (const channel of ['engineering', '@agent-0']) {
    const moved = { ...root, channel }
    assert.equal(restoreTurn({ ...moved, discussion: { ...progress, channel } }), undefined)
    assert.throws(() => turnRequest({ ...restored, root: moved }, []))
    assert.equal(
      transitionDiscussion({ phase: 'idle' }, { type: 'start', root: moved, plan: ready.plan })
        .phase,
      'failed',
    )
  }
})

test('channel replies quote only the unique prior job with the exact answer, author and root', () => {
  const root: TeamPost = {
    id: 'root',
    channel: 'general',
    repo: 'web',
    created: 1,
    author: 'You',
    body: 'Check',
  }
  function make(id: number, profile: string): Task {
    return {
      id,
      profile,
      job: 'job' + id,
      title: 'test',
      repo: root.repo,
      agent: 'Codex',
      source: 'Codex',
      access: 'read-only',
      stage: 'Review',
      branch: 'main',
      seconds: 1,
      outcome: 'completed',
      entries: [{ kind: 'assistant', text: profile + ' reply' }],
      handoff: {
        channel: root.channel,
        topic: root.body,
        from: id === 1 ? 'You' : 'Builder',
        discussion: root.id,
        attempt: crypto.randomUUID(),
        turn: id,
        limit: 2,
        previous: id === 1 ? undefined : 1,
      },
    }
  }
  function reply(t: Task): TeamPost {
    return {
      ...root,
      parent: root.id,
      id: 'discussion-root-' + t.job,
      task: t.id,
      author: t.profile!,
      body: t.entries[0].text,
      created: t.id + 1,
    }
  }
  const one = make(1, 'Builder'),
    two = make(2, 'Reviewer')
  one.profileId = 'build'
  two.profileId = 'review'
  const a = reply(one),
    b = reply(two)
  const rows = [root, a, b],
    tasks = [one, two]
  const update = {
    kind: 'finding' as const,
    job: one.job!,
    repo: 'web',
    author: a.author,
    source: one.id,
    body: 'Intermediate result',
    id: crypto.randomUUID(),
    created: 2,
  }
  const note = {
    ...a,
    body: update.body,
    id: 'team-update-' + update.id,
    reply: { type: 'note' as const, state: 'current' as const, update },
  }
  const links = discussionLinks('web', [...rows, note], tasks)
  assert.deepEqual(links.exchanges.get(b), rows)
  assert.equal(links.recipients.get(a.id), 'build')
  assert.equal(links.recipients.get(note.id), 'build')
  assert.equal(
    discussionLinks('web', [root, { ...note, pinned: true }], tasks).recipients.get(note.id),
    'build',
  )
  assert.equal(
    discussionLinks('web', [root, note], [{ ...one, job: 'resumed' }]).recipients.size,
    0,
  )
  assert.equal(links.recipients.get(b.id), 'review')
  assert.equal(
    discussionLinks('web', rows, [{ ...one, job: 'replacement' }, two]).recipients.size,
    0,
  )
  assert.equal(discussionLinks('web', rows, [one, two, { ...one, id: 40 }]).recipients.size, 0)
  assert.equal(links.quotes.has(a), false)
  assert.equal(links.parents.get(a), root)
  assert.equal(links.supporting.has(note), true)
  assert.equal(links.echoes.size, 0)
  const echo = {
    ...note,
    body: a.body,
    reply: { ...note.reply, update: { ...update, body: a.body } },
  }
  assert.equal(discussionLinks('web', [...rows, echo], tasks).echoes.has(echo), true)
  assert.equal(discussionLinks('web', [...rows, { ...echo, pinned: true }], tasks).echoes.size, 0)
  assert.equal(discussionLinks('web', [root, echo], tasks).echoes.size, 0)
  assert.equal(discussionLinks('web', [root, note], tasks).supporting.size, 0)
  for (const keep of [
    { ...note, pinned: true },
    { ...note, parent: 'other' },
    { ...note, body: 'changed' },
    { ...note, reply: { ...note.reply, update: { ...update, kind: 'blocker' as const } } },
    { ...note, reply: { ...note.reply, update: { ...update, replyTo: crypto.randomUUID() } } },
  ])
    assert.equal(discussionLinks('web', [...rows, keep], tasks).supporting.size, 0)
  assert.equal(discussionQuotes('web', rows, tasks).get(b), a)
  for (const stale of [
    [...rows, a],
    [...rows, root],
    [root, { ...a, body: 'edited' }, b],
    [root, a, { ...b, channel: 'other' }],
    [root, { ...a, author: 'Reviewer' }, b],
  ])
    assert.equal(discussionQuotes('web', stale, tasks).size, 0)
  for (const patch of [
    { repo: 'other' },
    { job: 'resumed' },
    { side: true },
    { following: true },
    { handoff: { ...one.handoff!, topic: 'unrelated' } },
  ])
    assert.equal(discussionQuotes('web', rows, [{ ...one, ...patch }, two]).size, 0)
  assert.equal(discussionQuotes('web', rows, [...tasks, { ...one, id: 4 }]).size, 0)
})

test('only a verified direct answer replaces its exact finding and never creates a public exchange', () => {
  const root = {
    repo: 'site',
    channel: '@build',
    author: 'You',
    id: 'question',
    body: 'What failed?',
    created: 1,
  }
  const answer = {
    ...root,
    parent: root.id,
    id: 'discussion-question-job',
    task: 42,
    author: 'Builder',
    body: 'Checkout timed out.',
    created: 3,
  }
  const task: Task = {
    repo: root.repo,
    source: 'Codex',
    access: 'read-only',
    agent: 'Codex',
    id: 42,
    job: 'job',
    profileId: 'build',
    profile: 'Builder',
    title: 'Check',
    branch: 'main',
    seconds: 0,
    stage: 'Review',
    outcome: 'completed',
    handoff: {
      discussion: root.id,
      channel: root.channel,
      attempt: crypto.randomUUID(),
      topic: root.body,
      from: 'You',
      limit: 1,
      turn: 1,
    },
    entries: [{ kind: 'assistant', text: answer.body }],
  }
  function finding(body: string) {
    const update = {
      id: 'note',
      repo: root.repo,
      source: 42,
      job: 'job',
      body,
      author: answer.author,
      kind: 'finding' as const,
      created: 2,
    }
    return {
      ...answer,
      id: 'team-update-note',
      body,
      created: 2,
      reply: { type: 'note' as const, state: 'current' as const, update },
    }
  }
  const note = finding(answer.body)
  const rows = [root, note, answer]
  const linked = discussionLinks(root.repo, rows, [task])
  assert.ok(linked.echoes.has(note))
  assert.ok(linked.supporting.has(note))
  assert.equal(linked.parents.size, 0)
  assert.equal(linked.exchanges.size, 0)
  for (const other of [
    finding('A separate observation.'),
    { ...note, pinned: true },
    { ...note, parent: 'other' },
  ]) {
    assert.equal(discussionLinks(root.repo, [root, other, answer], [task]).supporting.size, 0)
  }
  for (const patch of [
    { profileId: 'other' },
    { following: true },
    { outcome: 'failed' as const },
    { job: 'replacement' },
  ]) {
    assert.equal(discussionLinks(root.repo, rows, [{ ...task, ...patch }]).echoes.size, 0)
  }
  assert.equal(discussionLinks(root.repo, [...rows, answer], [task]).echoes.size, 0)
})
