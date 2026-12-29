import assert from 'node:assert/strict'
import test from 'node:test'
import type { Task } from '../src/tasks/types.ts'
import {
  canonicalLink,
  indexSessions,
  relatedSessions,
  handoff,
  idle,
} from '../src/workspace/githubSessionLinks.ts'
import { feedbackDraft } from '../src/workspace/githubFeedback.ts'

const repo = 'org/web'
const issue = canonicalLink(repo, 'issues', 7)
const pull = canonicalLink(repo, 'pull', 7)
function task(id: number, text: string): Task {
  return {
    id,
    repo: 'local/project',
    title: 'Triage #7',
    stage: 'Review',
    branch: 'dev',
    agent: 'Codex',
    seconds: 0,
    source: 'Local',
    entries: [{ kind: 'user', text }],
  }
}
test('canonical issue and PR links are distinct and deduplicated across user turns and batches', () => {
  const work = task(1, 'See [report](' + issue + ') and <' + issue + '1>.')
  work.entries.push({ kind: 'user', text: issue })
  const index = indexSessions([
    work,
    task(2, 'Inspect ' + pull + '.'),
    task(3, issue.replace('org', 'team')),
    task(4, 'See ' + issue.replace('org/web', 'Org/Web')),
  ])
  assert.deepEqual(
    relatedSessions(index, repo, 'issues', [7, 71]).sessions.map((t) => t.id),
    [1, 4],
  )
  assert.deepEqual(
    relatedSessions(index, repo, 'pull', [7]).sessions.map((t) => t.id),
    [2],
  )
  assert.deepEqual(
    relatedSessions(index, 'team/web', 'issues', [7]).sessions.map((t) => t.id),
    [3],
  )
  assert.deepEqual(relatedSessions(index, repo, 'issues', [71]).sessions, [work])
})
test('ignores non-operator output, partial URLs, lookalike hosts and metadata', () => {
  const work = task(
    1,
    [
      '#7',
      issue + '0',
      issue + '/files',
      issue + '?q=1',
      issue + '#comment',
      issue + 'abc',
      'other=' + issue,
      issue.replace('.com', '.com.bad'),
      issue.replace('https', 'http'),
      issue.replace('/7', '/07'),
    ].join(' '),
  )
  work.title = issue
  work.instructions = issue
  for (const kind of ['assistant', 'status', 'diff', 'tool'] as const)
    work.entries.push({ kind, text: issue })
  assert.deepEqual(relatedSessions(indexSessions([work]), repo, 'issues', [7]).sessions, [])
})
test('project reload rebuilds links and current status, including the canonical feedback draft link', () => {
  const comment = { id: 'c', url: pull + '#discussion_r1', author: 'dev', body: 'Fix a bug' }
  const snapshot = {
    repo,
    pull: 7,
    head: 'a'.repeat(40),
    total: 1,
    truncated: false,
    threads: [
      {
        id: 't',
        line: 1,
        path: 'a',
        comments: [comment],
        totalComments: 1,
        resolved: false,
        outdated: false,
      },
    ],
  }
  const work = task(2, feedbackDraft(snapshot, snapshot, ['t']).instructions!)
  const restored: Task[] = JSON.parse(JSON.stringify([work]))
  restored[0].stage = 'Done'
  assert.equal(
    relatedSessions(indexSessions(restored), repo, 'pull', [7]).sessions[0].stage,
    'Done',
  )
  assert.deepEqual(relatedSessions(indexSessions([]), repo, 'pull', [7]).sessions, [])
})
test('duplicate handoffs require current confirmation and reject stale or canceled actions', () => {
  const related = relatedSessions(indexSessions([task(1, issue)]), repo, 'issues', [7])
  const empty = relatedSessions(indexSessions([]), repo, 'issues', [7])
  assert.equal(handoff(idle, 'request', empty, false).phase, 'draft')
  assert.equal(handoff(idle, 'request', empty, true), idle)
  const pending = handoff(idle, 'request', related, false)
  assert.equal(pending.phase, 'confirming')
  assert.equal(handoff(pending, 'request', related, false), pending)
  assert.equal(handoff(pending, 'confirm', related, false).phase, 'draft')
  assert.equal(handoff(pending, 'confirm', empty, false), idle)
  assert.equal(handoff(pending, 'confirm', related, true), idle)
  const cancel = handoff(pending, 'cancel', related, false)
  assert.equal(cancel.phase, 'idle')
  assert.equal(handoff(cancel, 'confirm', related, false), idle)
})
