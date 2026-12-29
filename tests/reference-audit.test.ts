import test from 'node:test'
import assert from 'node:assert/strict'
import type { RecordItem } from '../shared/contracts.ts'
import { startRequest, promptLimit } from '../shared/contracts.ts'
import { composePrompt } from '../src/workspace/buildPrompt.ts'
import {
  auditReferences,
  referenceSelection,
  promptProblem,
} from '../src/workspace/referenceAudit.ts'
import type { Task } from '../src/tasks/types.ts'

const repo = 'local/site'
const first: RecordItem = {
  id: 'a',
  name: 'Refunds',
  kind: 'Knowledge',
  repo,
  body: '💸 Check the ledger.\n',
  savedAt: 17,
}
const second: RecordItem = {
  ...first,
  id: 'b',
  repo: undefined,
  name: 'Shared',
  history: [{ name: 'Initial', body: 'pending' }],
}
const agent: RecordItem = { kind: 'Agents', id: 'tester', name: 'Tester', body: 'Verify.' }
const { prompt, referenceReceipts } = composePrompt('Check 🧾', first.body, agent, undefined, [
  first,
  second,
])
const source: Task = {
  id: 147,
  repo,
  title: 'Check',
  source: 'Local',
  stage: 'Queued',
  branch: 'main',
  agent: 'Codex',
  seconds: 0,
  references: ['a', 'b'],
  referenceReceipts,
  entries: [
    { kind: 'user', text: prompt },
    { kind: 'user', text: 'Recheck.' },
  ],
}

test('each reference points to its exact body in the initial prompt, including repeated and non-ASCII text', () => {
  const parsed = startRequest.parse({
    session: { title: source.title, references: source.references, referenceReceipts },
    prompt,
    access: 'read-only',
    effort: 'medium',
  })
  const [a, b] = parsed.session!.referenceReceipts!
  assert.ok(a.start > prompt.indexOf(first.body) && b.start > a.end)
  assert.deepEqual(
    [a, b].map((r) => prompt.slice(r.start, r.end)),
    [first.body, second.body],
  )
  assert.deepEqual(
    auditReferences(source, [second, first]).map((r) => r.phase),
    ['current', 'current'],
  )
  assert.equal(referenceSelection([second, first], repo, ['a', 'b'], source).phase, 'ready')
})
test('review applies only to the selected revision and detects restoration and missing snapshots', () => {
  const receipt = referenceReceipts[0]
  for (const change of [
    { name: 'New' },
    { body: 'New' },
    { savedAt: 19 },
    { history: [{ name: first.name, body: first.body }] },
  ]) {
    const note = { ...first, ...change }
    const result = referenceSelection([note, second], repo, ['a'], source)
    assert.equal(result.phase, 'review')
    assert.equal(result.changed[0].saved?.body, first.body)
    assert.equal(referenceSelection([note, second], repo, ['b'], source).phase, 'ready')
  }
  assert.equal(
    auditReferences({ ...source, referenceReceipts: undefined }, [first])[0].phase,
    'unverified',
  )
  assert.equal(
    auditReferences({ ...source, referenceReceipts: [{ ...receipt, end: prompt.length + 1 }] }, [
      first,
    ])[0].phase,
    'unverified',
  )
  const start = prompt.indexOf(first.body)
  const invalid = { ...receipt, start, end: start + first.body.length }
  assert.equal(
    auditReferences({ ...source, referenceReceipts: [invalid] }, [first])[0].phase,
    'unverified',
  )
  assert.equal(auditReferences(source, [])[0].saved?.body, first.body)
})
test('blocked references do not leak their bodies or silently fall back to another project', () => {
  const foreign = { ...first, repo: 'elsewhere', body: 'unavailable' }
  assert.equal(auditReferences(source, [foreign])[0].note, undefined)
  for (const notes of [[foreign], [first, first], [], [{ ...first, body: '  ' }]]) {
    const result = referenceSelection(notes, repo, ['a'], source)
    assert.equal(result.phase, 'blocked')
    assert.deepEqual(result.selected, [])
  }
  assert.equal(referenceSelection([first], repo, ['a', 'a']).phase, 'blocked')
  assert.equal(promptProblem('x'.repeat(promptLimit)), undefined)
  assert.match(promptProblem('x'.repeat(promptLimit + 1))!, /by 1\./)
})
