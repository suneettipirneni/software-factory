import test from 'node:test'
import assert from 'node:assert/strict'
import type { RecordItem } from '../shared/contracts.ts'
import { searchReferences } from '../src/workspace/referenceSearch.ts'

function note(id: string, body: string, name = 'Guide', repo?: string): RecordItem {
  return { id, body, name, repo, kind: 'Knowledge' }
}
function ids(notes: RecordItem[], query: string) {
  return searchReferences(notes, 'web', query).map((hit) => hit.note.id)
}

test('current Knowledge only, with project before global on ties and no historical matches', () => {
  const global = note('a', 'refund')
  const local = note('z', 'refund', 'Guide', 'web')
  const old = { ...note('old', 'removed'), history: [{ name: 'refund', body: 'refund' }] }
  const hidden = note('hidden', 'refund', 'refund', 'api')
  const other = { ...global, kind: 'Agents' as const, id: 'not a note' }
  assert.deepEqual(ids([hidden, old, global, other, local], 'refund'), ['z', 'a'])
  assert.deepEqual(ids([local, global], 'refund'), ['z', 'a'])
  assert.deepEqual(
    searchReferences([local, global, hidden], 'api', 'refund').map((x) => x.note.id),
    ['hidden', 'a'],
  )
})

test('blank, punctuation, filler, numeric fragments and unrelated substrings return no results', () => {
  const notes = [note('x', 'please fix this 123 author release')]
  for (const query of ['', '   ', '!?', 'please fix this', '123', 'auth', 'lease', 'unknown'])
    assert.deepEqual(ids(notes, query), [])
})

test('a specific path beats filename, stem and repeated mentions in a brief', () => {
  const exact = note('z', 'Edit src/payments/refund.ts safely')
  const name = note('y', 'legacy/refund.ts', 'refund.ts')
  const log = note('x', 'refund '.repeat(1000))
  const other = note('a', 'src/payments/receipt.ts')
  const query = 'Please fix `src\\payments\\refund.ts:38`'
  const results = searchReferences([log, name, other, exact], 'web', query)
  assert.deepEqual(
    results.map((hit) => hit.note.id),
    ['z', 'y', 'x'],
  )
  assert.ok(results[0].matches.includes('src/payments/refund.ts'))
  assert.deepEqual(ids([other, note('n', 'index of releases')], 'src/index.ts'), [])
})

test('identifiers, components, exact phrases and repeated terms rank deterministically', () => {
  const exact = note('z', 'Use checkHTTPStatus to validate')
  const partial = note('a', 'check_http_status')
  assert.deepEqual(ids([partial, exact], 'checkHTTPStatus'), ['z', 'a'])
  assert.deepEqual(ids([partial, exact], 'http'), ['a', 'z'])
  const phrase = note('z', 'details', 'Refund policy')
  const reverse = note('a', 'details', 'Policy for refunds and refund')
  assert.deepEqual(ids([reverse, phrase], 'refund policy'), ['z', 'a'])
  assert.deepEqual(searchReferences([phrase], 'web', 'refund Refund refund')[0].matches, ['refund'])
})

test('Unicode normalization and excerpt offsets survive long bodies and surrounding emoji', () => {
  const doc = note(
    'x',
    'İ '.repeat(120000) + '😀'.repeat(75) + 'Cafe\u0301 退款规则' + '😀'.repeat(140),
  )
  const [hit] = searchReferences([doc], 'web', 'CAFÉ 退款')
  assert.deepEqual(hit.matches, ['CAFÉ', '退款'])
  assert.ok(hit.excerpt.includes('Café 退款'))
  assert.ok(hit.excerpt.length <= 180)
  assert.equal(Buffer.from(hit.excerpt).toString(), hit.excerpt)
  assert.ok(hit.excerpt.startsWith('…') && hit.excerpt.endsWith('…'))
})

test('renames, body revisions and scope changes invalidate stale hits', () => {
  const doc = note('a', 'billing', 'Orders')
  assert.deepEqual(ids([doc], 'billing'), ['a'])
  doc.body = 'checkout'
  doc.name = 'Payments'
  assert.deepEqual(ids([doc], 'billing orders'), [])
  assert.deepEqual(ids([doc], 'payments'), ['a'])
  doc.repo = 'other'
  assert.deepEqual(ids([doc], 'payments'), [])
})
