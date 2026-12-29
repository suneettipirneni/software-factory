import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDraft } from '../src/team/formatDraft.ts'

test('inline formatting toggles around the selection and preserves surrounding text', () => {
  const draft = { body: 'check cache', start: 6, end: 11 }
  for (const kind of ['bold', 'italic', 'code'] as const) {
    const applied = formatDraft(draft, kind)
    assert.equal(applied.phase, 'ready')
    assert.equal(applied.body.slice(applied.start, applied.end), 'cache')
    assert.deepEqual(formatDraft(applied, kind), { ...draft, phase: 'ready' })
  }
})
test('block formatting handles embedded fences and selected lines', () => {
  const draft = { body: 'a\n```', start: 0, end: 5 }
  const code = formatDraft(draft, 'code')
  assert.equal(code.phase, 'ready')
  assert.equal(code.body, '````\na\n```\n````')
  const quote = formatDraft(draft, 'quote')
  assert.equal(quote.phase, 'ready')
  assert.equal(quote.body, '> a\n> ```')
})
test('stale ranges and edits exceeding the draft limit are rejected', () => {
  assert.equal(formatDraft({ body: 'a', start: 0, end: 2 }, 'code').phase, 'invalid')
  assert.equal(formatDraft({ body: 'a'.repeat(8999), start: 0, end: 1 }, 'bold').phase, 'too-long')
})
