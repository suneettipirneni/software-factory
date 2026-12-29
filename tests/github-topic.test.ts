import assert from 'node:assert/strict'
import test from 'node:test'
import { teamPost } from '../shared/contracts.ts'
import type { WorkItem } from '../shared/github.ts'
import {
  githubTopic,
  topicFor,
  topicId,
  topicUrl,
  type GitHubTopic,
} from '../shared/githubTopic.ts'
import { goalSource } from '../shared/goalSource.ts'
import { planMerge } from '../src/workspace/mergeRecords.ts'

const repo = 'Factory/Desk'
const item: WorkItem = {
  url: 'https://github.com/factory/desk/issues/12',
  number: 12,
  title: 'Improve the editor',
  updatedAt: '2026-12-29T09:00:00Z',
  author: null,
  body: 'untrusted body',
  labels: [],
}
const pull: WorkItem = {
  ...item,
  url: 'https://github.com/Factory/Desk/pull/12',
  headRefOid: 'ab'.repeat(20),
}
const issue = topicFor(repo, 'issues', item)!
const pr = topicFor(repo, 'pull', pull)!
function root(topic: GitHubTopic, channel = 'engineering', project = 'web') {
  return teamPost.parse({
    repo: project,
    id: topicId(project, topic),
    github: topic,
    author: 'You',
    channel,
    body: 'Please review',
    created: 1,
  })
}

test('real Team storage preserves compact issue and pull provenance without body or external URL', () => {
  assert.deepEqual(issue, {
    repo,
    number: 12,
    kind: 'issues',
    title: item.title,
    updatedAt: item.updatedAt,
  })
  assert.deepEqual(pr, { ...issue, kind: 'pull', head: pull.headRefOid })
  assert.deepEqual(root(issue).github, issue)
  assert.deepEqual(root(pr).github, pr)
  assert.equal(topicUrl(pr), pull.url)
  assert.equal(topicUrl(issue), 'https://github.com/Factory/Desk/issues/12')
  assert.equal(teamPost.parse({ ...root(issue), github: undefined }).github, undefined)
  assert.throws(() => teamPost.parse({ ...root(pr), github: { ...pr, head: undefined } }))
})

test('only canonical github.com item routes match the exact selected repository, kind and number', () => {
  for (const url of [
    item.url + '/',
    'http://github.com/factory/desk/issues/12',
    'https://github.com.evil/factory/desk/issues/12',
    'https://github.com@evil.test/factory/desk/issues/12',
    'https://github.com/other/desk/issues/12',
    'https://github.com/factory/desk/issues/012',
    'https://github.com/factory/desk/issues/123',
    'https://github.com/factory/desk/issues/../issues/12',
    'https://github.com/factory%2fdesk/issues/12',
    'https://github.com/factory/desK/issues/12',
    pull.url,
    item.url + '?x',
    item.url + '#comment',
  ])
    assert.equal(topicFor(repo, 'issues', { ...item, url }), undefined, url)
  assert.equal(topicFor(repo, 'issues', { ...item, headRefOid: pull.headRefOid }), undefined)
  assert.equal(topicFor(repo, 'pull', { ...pull, headRefOid: undefined }), undefined)
  assert.equal(topicFor(repo, 'pull', { ...pull, headRefOid: 'bad' }), undefined)
})

test('invalid attribution fails closed and truncation preserves whole unicode characters', () => {
  for (const patch of [
    ...['bad', 'a/..', 'a/.', 'a/b/c', '-team/a', 'a/b?x', 'a/'.concat('x'.repeat(101))].map(
      (repo) => ({ repo }),
    ),
    ...[0, -1, 1.25, 2147483648, Infinity].map((number) => ({ number })),
    ...['', ' ', 'line\nbreak', 'tab\tcontrol', 'a\u2028b', 'a\u202Eb', 'x'.repeat(257)].map(
      (title) => ({ title }),
    ),
    { updatedAt: '2026-02-30T00:00:00Z' },
    { updatedAt: 'yesterday' },
    { head: pull.headRefOid },
    { kind: 'pull' },
    { url: 'https://untrusted.test' },
    { kind: 'pull', head: 'x'.repeat(40) },
  ])
    assert.equal(githubTopic.safeParse({ ...issue, ...patch }).success, false)
  assert.equal(
    topicFor(repo, 'issues', { ...item, title: 'x'.repeat(255) + '😀tail' })?.title,
    'x'.repeat(255),
  )
  assert.equal(topicFor(repo, 'issues', { ...item, title: 'x'.repeat(257) })?.title.length, 256)
})

test('root identity is stable across revisions and channels, isolated by project, repo, kind and number', () => {
  const current = root(pr)
  const revised = root(
    {
      ...pr,
      head: 'c'.repeat(40),
      repo: 'FACTORY/desk',
      title: 'Edited',
      updatedAt: '2027-02-01T00:00:00Z',
    },
    'triage',
  )
  assert.equal(current.id, revised.id)
  for (const other of [
    root(issue),
    root({ ...pr, number: 13 }),
    root({ ...pr, repo: 'other/desk' }),
    root(pr, 'engineering', 'Web'),
  ])
    assert.notEqual(current.id, other.id)
  const project = 'z'.repeat(139)
  const long = { ...pr, repo: 'a'.repeat(39) + '/' + 'b'.repeat(100) }
  const id = topicId(project + 'a', long)
  assert.notEqual(id, topicId(project + 'b', long))
  goalSource.parse({
    channel: 'engineering',
    root: id,
    selected: id,
    messages: [{ id, author: 'You', body: 'Check', created: 1 }],
  })
})

test('concurrent windows deduplicate identical shares and require review for divergent roots', () => {
  const local = root(pr)
  const same = planMerge('team', [], [local], [root(pr)])
  assert.equal(same.phase, 'mergeable')
  assert.deepEqual(same.rows, [local])
  for (const remote of [
    root(pr, 'review'),
    root({ ...pr, head: '1'.repeat(40) }),
    { ...local, body: 'Different' },
  ])
    assert.equal(planMerge('team', [], [local], [remote]).phase, 'manual')
  const independent = planMerge('team', [], [local], [root(issue)])
  assert.equal(independent.phase, 'mergeable')
  assert.equal(independent.rows.length, 2)
})
