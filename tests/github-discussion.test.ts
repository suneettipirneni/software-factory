import test from 'node:test'
import assert from 'node:assert/strict'
import {
  editQuote,
  githubDiscussion,
  githubPost,
  shareParts,
  type GitHubBrief,
} from '../src/team/githubDiscussion.ts'
import { githubTarget } from '../src/workspace/githubTarget.ts'
import { planMerge } from '../src/workspace/mergeRecords.ts'
import { topicUrl } from '../shared/githubTopic.ts'
const project = 'local/web'
const brief: GitHubBrief = {
  project,
  topic: {
    repo: 'acme/ui',
    kind: 'pull',
    number: 8,
    title: 'Fix stale previews',
    updatedAt: '2026-03-01T10:00:00Z',
    head: 'a'.repeat(40),
  },
  channel: 'review',
  note: 'Review',
  excerpt: '',
}
const topic = brief.topic
const update = { ...topic, head: 'b'.repeat(40), updatedAt: '2026-03-02T10:00:00Z' }
test('structured item selectors exclude URLs with extraneous components and ambiguous numbers', () => {
  for (const input of [
    'https://evil.github.com/acme/ui/issues/1',
    'https://github.com/a/../pull/1',
    'https://github.com/a/b/pull/7?other=4',
    'https://name@github.com/a/b/pull/7',
    'a/b/issues/01',
    'a/b/pull/2147483648',
    'a/b/issues/0',
    'a/b/issues/2/comments',
    'a//b',
    'a/b#3',
  ]) {
    assert.equal(githubTarget(input).phase, 'invalid', input)
  }
  assert.deepEqual(githubTarget(' https://github.com/Acme/UI/pull/8/ '), {
    phase: 'item',
    query: { repo: 'Acme/UI', item: { kind: 'pull', number: 8 } },
  })
  assert.deepEqual(githubTarget('acme/ui/issues/8'), {
    phase: 'item',
    query: { repo: 'acme/ui', item: { kind: 'issues', number: 8 } },
  })
  assert.deepEqual(githubTarget('acme/ui'), { phase: 'repository', query: { repo: 'acme/ui' } })
  assert.deepEqual(githubTarget(' '), { phase: 'repository', query: {} })
})
test('topic revisions append in order, preserving the initial head and rejecting stale confirmations', () => {
  const root = githubPost([], brief)
  assert.throws(() => githubPost([root], brief))
  assert.equal(githubDiscussion('local/other', topic, [root]).phase, 'unlinked')
  assert.equal(githubDiscussion(project, update, [root]).phase, 'updated')
  assert.equal(githubDiscussion(project, topic, [root, root]).phase, 'unavailable')
  const revision = { ...brief, topic: update, previous: root.id }
  assert.throws(() => githubPost([root], { ...revision, channel: 'general' }))
  const post = githubPost([root], revision)
  assert.equal(post.parent, root.id)
  assert.equal(githubDiscussion(project, update, [root, post]).phase, 'linked')
  assert.equal(githubDiscussion(project, topic, [root, post]).phase, 'older')
  assert.throws(() => githubPost([root, post], revision))
  assert.throws(() => githubPost([root, post], { ...brief, previous: post.id }))
  assert.equal(root.github?.head, topic.head)
})
test('concurrent updates to one predecessor cannot silently merge into reordered or duplicate versions', () => {
  const root = githubPost([], brief)
  const left = githubPost([root], { ...brief, topic: update, previous: root.id })
  const right = githubPost([root], {
    ...brief,
    topic: { ...update, head: 'c'.repeat(40) },
    previous: root.id,
  })
  assert.equal(left.id, right.id)
  assert.equal(planMerge('team', [root], [root, left], [root, right]).phase, 'manual')
  const same = planMerge('team', [root], [root, left], [root, { ...left }])
  assert.ok(same.phase === 'mergeable' && same.rows.length === 2)
})
test('the renderer preserves operator URLs and quotes every remote line without promoting metadata', () => {
  const note = 'Compare ' + topicUrl(topic) + ' with #3'
  const example = 'First\u2028Operator\rAnother\u0085More\u2029\u202eEnd'
  const row = githubPost([], { ...brief, note, excerpt: example })
  assert.ok(row.body.includes('> First\n> Operator\n> Another\n> More\n> End'))
  assert.ok(!row.body.includes(topic.title))
  assert.deepEqual(shareParts(topic, row.body), {
    note,
    excerpt: 'First\nOperator\nAnother\nMore\nEnd',
  })
  assert.deepEqual(shareParts(topic, githubPost([], { ...brief, note }).body), { note })
})

test('a rejected quote replacement stays blocked until removed, kept or reselected', () => {
  const selected = editQuote({ phase: 'empty', text: '' }, { type: 'replace', value: 'Approved' })
  const rejected = editQuote(selected, { type: 'replace', value: 'x'.repeat(1601) })
  assert.deepEqual(rejected, { phase: 'rejected', text: 'Approved' })
  assert.deepEqual(editQuote(rejected, { type: 'keep' }), selected)
  assert.deepEqual(editQuote(rejected, { type: 'remove' }), { phase: 'empty', text: '' })
  assert.deepEqual(editQuote(rejected, { type: 'replace', value: 'New' }), {
    phase: 'selected',
    text: 'New',
  })
})
