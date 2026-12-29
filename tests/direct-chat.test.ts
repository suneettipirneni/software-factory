import assert from 'node:assert/strict'
import test from 'node:test'
import type { RecordItem, TeamPost } from '../shared/contracts.ts'
import { directChat, directHistory } from '../src/team/directChat.ts'

const agent: RecordItem = {
  id: 'build',
  kind: 'Agents',
  name: 'Builder',
  body: 'Check tests',
  repo: 'web',
}
test('direct messages require a single available project profile and a free discussion', () => {
  const chat = (agents: RecordItem[], online = true, busy = false) =>
    directChat('@build', 'web', agents, online, busy)
  assert.equal(chat([agent, agent]).phase, 'unavailable')
  assert.equal(chat([{ ...agent, repo: 'elsewhere' }]).phase, 'unavailable')
  assert.equal(chat([agent], false).phase, 'waiting')
  assert.equal(chat([agent], true, true).phase, 'waiting')
  const result = chat([agent, { ...agent, repo: 'elsewhere' }])
  assert.equal(result.phase, 'ready')
  assert.equal(result.plan.limit, 1)
  assert.equal(result.plan.repo, 'web')
})
test('only six earlier answered messages in the same project and DM enter context', () => {
  const root: TeamPost = {
    id: 'now',
    channel: '@build',
    repo: 'web',
    body: 'current',
    created: 1,
    author: 'You',
  }
  const exchange = (id: string): TeamPost[] => [
    { ...root, id, body: id },
    {
      ...root,
      id: 'discussion-' + id + '-1',
      parent: id,
      task: 1,
      author: 'Builder',
      body: 'answer',
    },
  ]
  const rows = [
    ...Array.from({ length: 7 }, (_, i) => exchange(String(i))).flat(),
    ...exchange('foreign').map((p) => ({ ...p, repo: 'other' })),
    ...exchange('else').map((p) => ({ ...p, channel: '@lead' })),
    exchange('pending')[0],
    root,
    ...exchange('later'),
  ]
  assert.deepEqual(
    directHistory(root, rows)
      .split('\n')
      .map((line) => JSON.parse(line).question),
    ['1', '2', '3', '4', '5', '6'],
  )
})

test('a queued DM includes a late reply to the preceding question but excludes later messages', () => {
  const earlier: TeamPost = {
    id: 'first',
    channel: '@build',
    repo: 'web',
    body: 'First question',
    created: 1,
    author: 'You',
  }
  const queued = { ...earlier, id: 'second', body: 'Follow-up' }
  const later = { ...earlier, id: 'third', body: 'Future question' }
  const answer = (p: TeamPost) => ({
    ...p,
    id: 'discussion-' + p.id + '-job',
    author: 'Builder',
    task: 4,
    parent: p.id,
    body: 'Answer to ' + p.body,
  })
  const history = directHistory(queued, [
    earlier,
    queued,
    later,
    answer(later),
    answer(queued),
    { ...answer(earlier), repo: 'other' },
    answer(earlier),
  ])
  assert.deepEqual(JSON.parse(history), { question: earlier.body, answer: answer(earlier).body })
})
