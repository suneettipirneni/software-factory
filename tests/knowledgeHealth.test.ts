import test from 'node:test'
import assert from 'node:assert/strict'
import { recordItem, type RecordItem } from '../shared/contracts.ts'
import { restoreReference, saveReference } from '../src/workspace/knowledge.ts'
import { canSubmit, compare, revise } from '../src/workspace/knowledgeReview.ts'
import {
  extraParagraphs,
  knowledgeHealth,
  prepareRevision,
  sameLibrary,
  reviewKey,
  recentlyReviewed,
} from '../src/workspace/knowledgeHealth.ts'

const repo = 'local/a'
const shared: RecordItem = {
  kind: 'Knowledge',
  name: 'Shared',
  id: 'shared',
  body: 'Run pnpm test before every release to check the API, migrations, command line tools and the integration suite.\n\nCheck desktop builds.',
}
const local: RecordItem = {
  ...shared,
  id: 'local',
  name: 'Local',
  repo,
  body: shared.body.replace('desktop', 'mobile'),
}
const foreign: RecordItem = { ...shared, id: 'foreign', repo: 'local/b' }
const day = 86_400_000
const now = 120 * day

test('Knowledge health checks current bodies in scope, including shared references in either order', () => {
  for (const records of [
    [shared, local, foreign],
    [local, foreign, shared],
  ]) {
    const { total, findings } = knowledgeHealth(records, repo, now)
    assert.equal(total, 2)
    assert.equal(findings.length, 1)
    assert.equal(findings[0].label, 'Overlap')
    assert.equal(findings[0].target, local)
    assert.equal(findings[0].source, shared)
    assert.match(findings[0].evidence, /shared five-word phrases/)
    assert.throws(
      () =>
        prepareRevision(
          records,
          repo,
          { ...findings[0], target: shared, source: local },
          'Private',
        ),
      /destination/,
    )
  }
})

test('line endings match, command case and indentation matter, short boilerplate and old revisions do not trigger matches', () => {
  const crlf = { ...local, body: shared.body.replaceAll('\n', '\r\n') + '\r\n' }
  const { findings } = knowledgeHealth([shared, crlf, { ...crlf, id: 'copy' }], repo, now)
  assert.deepEqual(
    findings.map((x) => x.label),
    ['Duplicate', 'Duplicate'],
  )
  const notes = [
    'Run pnpm test',
    'Run pnpm build',
    'run pnpm test',
    '    Run pnpm test',
    '  ',
    '',
    'Run pnpm deploy',
  ].map((body, i) => ({
    ...local,
    id: String(i),
    body,
    history: [{ name: 'Older', body: shared.body }],
  }))
  const different = {
    ...shared,
    id: 'different',
    body: shared.body + '\n\n' + Array.from({ length: 55 }, (_, i) => 'option' + i).join(' '),
  }
  assert.deepEqual(
    knowledgeHealth(
      [...notes, shared, different, { ...shared, id: 'test', kind: 'Playbooks' }],
      repo,
      now,
    ).findings,
    [],
  )
})

test('only dated references reach review age and local review marks expire after 90 days or a revision', () => {
  const aged = { ...local, savedAt: now - 90 * day }
  const younger = { ...local, id: 'recent', body: 'Recent', savedAt: aged.savedAt + 1 }
  const { findings } = knowledgeHealth(
    [aged, younger, { ...shared, body: 'Undated' }, { ...foreign, savedAt: 0 }],
    repo,
    now,
  )
  assert.equal(findings.length, 1)
  assert.equal(findings[0].label, 'Aging')
  assert.match(findings[0].evidence, /90 days/)
  assert.equal(recentlyReviewed(aged.savedAt, now), false)
  assert.equal(recentlyReviewed(younger.savedAt, now), true)
  assert.equal(recentlyReviewed(now + 1, now), false)
  assert.notEqual(
    reviewKey(findings[0]),
    reviewKey({ ...findings[0], target: { ...aged, savedAt: now } }),
  )
})

test('consolidation creates exactly one restorable revision, leaving other references and snapshots intact', () => {
  const edited = saveReference({ ...local, body: 'First' }, local, now)
  const refs = [shared, edited, foreign]
  const snapshot = structuredClone(refs)
  const finding = knowledgeHealth(refs, repo, now).findings[0]
  const body = edited.body + '\n\nCheck desktop builds.'
  const next = saveReference(edited, prepareRevision(refs, repo, finding, body), now + 1)
  assert.equal(next.id, local.id)
  assert.equal(next.repo, repo)
  assert.equal(next.body, body)
  assert.deepEqual(
    next.history?.map((x) => x.body),
    ['First', local.body],
  )
  assert.equal(restoreReference(next, 2, now + 2).body, local.body)
  assert.deepEqual(refs, snapshot)
})

test('stale sources and targets, missing entries, changed scopes, no-op and oversized drafts fail closed', () => {
  const initial = [shared, local]
  const finding = knowledgeHealth(initial, repo, now).findings[0]
  for (const refs of [
    [local],
    [shared],
    [shared, { ...local, body: 'changed' }],
    [{ ...shared, savedAt: now }, local],
    [shared, { ...local, repo: 'local/b' }],
  ]) {
    assert.throws(() => prepareRevision(refs, repo, finding, 'new text'), /changed/)
    assert.equal(sameLibrary(refs, initial), false)
  }
  assert.equal(sameLibrary(recordItem.array().parse(initial), initial), true)
  assert.throws(() => prepareRevision(initial, repo, finding, local.body), /draft/)
  assert.throws(() => prepareRevision(initial, repo, finding, '  '), /draft/)
  assert.throws(() => prepareRevision(initial, repo, finding, 'ö'.repeat(24577)), /48 KB/)
})

test('revision workflow requires global confirmation and ignores duplicate submits or stale failures on retry', () => {
  const sharedCopy = { ...shared, id: 'copy' }
  const start = compare(knowledgeHealth([shared, sharedCopy], repo, now).findings[0])
  assert.equal(canSubmit(start), false)
  const draft = revise(start, { type: 'edit', body: 'Different text' })
  assert.equal(revise(draft, { type: 'check', attempt: 1 }), draft)
  assert.equal(revise(draft, { type: 'swap' }), draft)
  const confirmed = revise(draft, { type: 'confirm', value: true })
  assert.equal(canSubmit(confirmed), true)
  const pending = revise(confirmed, { type: 'check', attempt: 1 })
  assert.equal(pending.stage, 'checking')
  assert.equal(revise(pending, { type: 'check', attempt: 2 }), pending)
  assert.equal(revise(pending, { type: 'edit', body: 'Later' }), pending)
  const failed = revise(pending, { type: 'fail', attempt: 1, message: 'Offline' })
  assert.equal(failed.stage, 'failed')
  assert.equal(failed.draft, draft.draft)
  const retry = revise(failed, { type: 'check', attempt: 2 })
  assert.equal(revise(retry, { type: 'fail', attempt: 1, message: 'Stale' }), retry)
  assert.equal(revise(failed, { type: 'edit', body: 'Fix' }).stage, 'comparing')
})

test('swap switches the destination only for equivalent scopes, with a clean draft and fresh permission', () => {
  const mixed = compare(knowledgeHealth([local, shared], repo, now).findings[0])
  assert.equal(revise(mixed, { type: 'swap' }), mixed)
  const copy = { ...shared, id: 'copy' }
  const pair = compare(knowledgeHealth([shared, copy], repo, now).findings[0])
  const swap = revise(revise(pair, { type: 'confirm', value: true }), { type: 'swap' })
  assert.equal(swap.review.target, shared)
  assert.equal(swap.review.source, copy)
  assert.equal(swap.confirmed, false)
})

test('add missing paragraphs skips repeated content but preserves complete fenced code blocks', () => {
  assert.equal(extraParagraphs(local.body, shared.body), 'Check desktop builds.')
  assert.equal(extraParagraphs(local.body, local.body), '')
  const sample = '~~~ts\nlet a = 1\n\nconsole.log(a)\n~~~'
  assert.equal(extraParagraphs('~~~ts\nlet a = 1', sample), sample)
})
