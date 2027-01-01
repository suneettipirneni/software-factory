import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { supervisor } from '../server/codex/supervisor.ts'
import { boardService } from '../server/board.ts'
import { openStore } from '../server/storage.ts'
import { humanChat } from '../src/team/humanChat.ts'
import { codexStream } from '../src/transcript/stream.ts'
import type { Entry, Task } from '../src/tasks/types.ts'
import { sessionPrompt } from '../shared/sessionResult.ts'
import { startRequest } from '../shared/contracts.ts'
import { buildFeed, notices } from '../src/team/feed.ts'

test('ordinary human posts receive optional quiet responses from an existing teammate job', async (t) => {
  const db = openStore('.', ':memory:')
  const binary = resolve('tests/fixtures/codex')
  db.save({
    key: 'library',
    value: [{ id: 'qa', role: 'Tester', name: 'Jamie', kind: 'Agents', body: '' }],
  })
  const board = boardService({ cwd: '.', binary, check() {}, catalog: async () => [], storage: db })
  const runner = supervisor('.', binary, db, undefined, undefined, board)
  t.after(() => {
    runner.close()
    board.close()
    db.close()
  })
  let source = 100
  const repo = 'local/.'
  for (const channel of ['general', 'coffee', 'iss-4', '@someone']) {
    const post = {
      repo,
      id: randomUUID(),
      author: 'You',
      channel,
      body: 'Ha! green at last',
      created: Date.now(),
    }
    db.save({ key: 'team', value: [post] })
    async function turn(kind: string) {
      const input = startRequest.parse({
        requestId: randomUUID(),
        access: 'read-only',
        effort: 'medium',
        origin: { repo, source: ++source, reporter: 'Jamie' },
        session: { title: 'Existing request', profileId: 'qa' },
        prompt: 'Check existing request fixture ' + kind,
      })
      const job = runner.start(input, input.requestId, input)
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      let entries: Entry[] = []
      const stream = codexStream((next) => {
        entries = next
      })
      for (const line of db.events(job.id)) stream.write(line)
      await stream.close()
      const admitted = db.snapshot().tasks!.find((r) => r.id === source)!
      return { ...admitted, entries: [...admitted.entries, ...entries] } as Task
    }
    assert.ok(!(await turn('silent fixture')).entries.some((e) => e.teamUpdate))
    const task = await turn(channel === 'coffee' ? 'banter fixture' : 'emoji')
    const view = (posts = [post]) => humanChat(repo, posts, [task])
    if (channel === 'coffee') assert.equal(view().messages[0]?.body, 'Worth the wait!')
    else if (channel !== '@someone')
      assert.deepEqual(view().reactions.get(post), [{ agent: 'qa', author: 'Jamie', body: '🎉' }])
    else assert.ok(!task.entries.some((e) => e.teamUpdate))
    if (channel === 'general') {
      const entries = [...task.entries, sessionPrompt('Follow up', task)]
      const resumed = { ...task, entries, base: entries.length, job: randomUUID() }
      assert.deepEqual(
        humanChat(repo, [post], [resumed]).reactions.get(post),
        view().reactions.get(post),
      )
      assert.equal(
        humanChat(
          repo,
          [post],
          [{ ...resumed, entries: [...task.entries, { kind: 'user', text: 'Foreign' }] }],
        ).reactions.size,
        0,
      )
    }
    assert.ok(!(await turn('retry')).entries.some((e) => e.teamUpdate))
    assert.ok(
      !notices(buildFeed(repo, [post], [task], [])).some(
        (p) => p.body === 'Worth the wait!' || p.body === '🎉',
      ),
    )
    for (const rows of [
      [],
      [post, post],
      [{ ...post, channel: 'moved' }],
      [{ ...post, body: 'Correction' }],
    ]) {
      assert.equal(view(rows).messages.length + view(rows).reactions.size, 0)
    }
  }
})

import { discussionLinks } from '../src/team/discussionQuotes.ts'
import { completion, type Discussion } from '../src/team/discussion.ts'
test('quiet completion requires the exact human target and DM handoff. Errors and other replies stay distinct', () => {
  const job = randomUUID(),
    attempt = randomUUID()
  const root = {
    repo: 'demo',
    channel: '@qa',
    author: 'You',
    created: 1,
    body: 'Just a reaction.',
    id: randomUUID(),
  }
  const n = {
    id: randomUUID(),
    kind: 'reaction' as const,
    job,
    source: 1,
    author: 'Jamie',
    created: 2,
    repo: root.repo,
    human: { agent: 'qa', channel: root.channel, created: 1, body: root.body },
    replyTo: root.id,
    body: '🎉',
  }
  const turn: Discussion = {
    root,
    turns: 0,
    attempt,
    limit: 1,
    job,
    current: 1,
    speakers: [{ agent: { kind: 'Agents', id: 'qa', name: 'Jamie', body: '' }, assignments: [] }],
  }
  const task = {
    id: 1,
    profile: 'Jamie',
    profileId: 'qa',
    access: 'read-only',
    source: 'Codex',
    job,
    repo: root.repo,
    outcome: 'completed',
    handoff: {
      discussion: root.id,
      attempt,
      topic: root.body,
      channel: root.channel,
      turn: 1,
      limit: 1,
      from: 'You',
    },
    entries: [{ kind: 'status', text: n.body, teamUpdate: n }],
  } as Task
  const second = { ...root, id: randomUUID(), body: 'Another message.' }
  const another = {
    ...n,
    id: randomUUID(),
    replyTo: second.id,
    human: { ...n.human, body: second.body },
  }
  const prior = { ...task, entries: [...task.entries, { ...task.entries[0], teamUpdate: another }] }
  const entries = [...prior.entries, sessionPrompt('Continue', prior)]
  const resumed = { ...prior, entries, base: entries.length, job: randomUUID() }
  assert.equal(humanChat(root.repo, [root, second], [resumed]).reactions.size, 2)
  assert.equal(
    humanChat(root.repo, [root, { ...second, body: 'Edited' }], [resumed]).reactions.size,
    1,
  )
  assert.equal(completion(turn, task), 'acknowledged')
  for (const outcome of ['failed', 'stopped'] as const)
    assert.equal(completion(turn, { ...task, outcome }), 'stop')
  assert.equal(completion(turn, { ...task, entries: [] }), 'stop')
  assert.equal(
    completion(turn, {
      ...task,
      entries: [{ ...task.entries[0], teamUpdate: { ...n, replyTo: randomUUID() } }],
    }),
    'stop',
  )
  for (const body of ['🎉', '🎉 Excellent!']) {
    const answer = {
      ...root,
      id: 'discussion-' + root.id + '-' + job,
      task: 1,
      created: 3,
      parent: root.id,
      body,
      author: 'Jamie',
    }
    assert.equal(
      discussionLinks(
        root.repo,
        [root, answer],
        [{ ...task, entries: [...task.entries, { kind: 'assistant', text: body }] }],
      ).echoes.has(answer),
      body === n.body,
    )
  }
})
