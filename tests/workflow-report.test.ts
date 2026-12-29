import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

const report = createRequire(import.meta.url)('./workflow-report.cjs')

function gallery(t: TestContext, journal: string, files: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'sf-report-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'JOURNAL.md'), journal)
  for (const file of files) writeFileSync(join(dir, file), '')
  symlinkSync('JOURNAL.md', join(dir, 'redirect.txt'))
  report(dir)
  return readFileSync(join(dir, 'index.html'), 'utf8')
}

test('signed-in fractional timestamps preserve captures, check results and completion', (t) => {
  const html = gallery(
    t,
    [
      '# Builder handoffs · Signed-in Codex · 2026',
      '0.1s · [Open <draft>](00-source.png)',
      '105.3s · [Run checks](checks.txt)',
      '108.9s · Workflow complete.',
    ].join('\n'),
    ['00-source.png', 'checks.txt'],
  )
  assert.match(html, /SIGNED-IN CODEX/)
  assert.match(html, /<h1>Builder handoffs<\/h1>/)
  assert.match(html, /<time>108\.9s<\/time>/)
  assert.match(html, /Completed<\/b> · 1 capture/)
  assert.match(html, /alt="Open &lt;draft&gt;"/)
  assert.match(html, /href="checks.txt"/)
})

test('fixture failures show the diagnostic capture without treating error text as success', (t) => {
  for (const mode of ['Local fixture', 'Fixture']) {
    const html = gallery(
      t,
      '# Knowledge <workflow> · ' + mode + ' · 2026\n3s · Failed · Workflow complete.',
      ['failure.png'],
    )
    assert.match(html, /LOCAL FIXTURE/)
    assert.match(html, /Knowledge &lt;workflow&gt;/)
    assert.match(html, /Needs attention/)
    assert.match(html, /src="failure.png"/)
  }
})

test('integer developer journals only link local files in this run', (t) => {
  const html = gallery(
    t,
    [
      '# Factory developer workflow • 2026',
      '1s · [Gone](absent.png) [Outside](../report.txt) [Indirect](redirect.txt)',
      '2s · Workflow complete.',
    ].join('\n'),
  )
  assert.match(html, /<h1>Developer workflow<\/h1>/)
  assert.match(html, /Completed<\/b> · 0 captures/)
  assert.doesNotMatch(html, /href="(?:absent|\.\.|redirect)/)
})

test('a terminal failure shows the multi-line reason and cannot masquerade as later completion', (t) => {
  const html = gallery(
    t,
    [
      '# Branch review · Signed-in Codex · 2026',
      '2.4s · [Review](06-review.png)',
      '6.2s · Failed · Assertion failed',
      'Expected <h2> and found two matches.',
      '7s · Workflow complete.',
    ].join('\n'),
    ['failure.png', 'failure.txt', '06-review.png'],
  )
  assert.match(html, /Failed at 6.2s/)
  assert.match(html, /Expected &lt;h2&gt;/)
  assert.doesNotMatch(html, /<time>7s|Completed<\/b>/)
  assert.match(html, /href="failure.png"/)
  assert.match(html, /href="failure.txt"/)
})

test('branch review shortcuts use the existing frame positions and skip missing screenshots', (t) => {
  const html = gallery(
    t,
    [
      '# Branch review · Local fixture · 2026',
      '1s · [Start](01-changes.png)',
      '2s · [Discussion](06-review.png)',
      '3s · [Missing](12-held.png)',
      '4s · [Check](19-verified.png)',
    ].join('\n'),
    ['01-changes.png', '06-review.png', '19-verified.png'],
  )
  assert.match(html, /No completion event recorded/)
  assert.match(html, /href="#frame-1">Discussion/)
  assert.match(html, /href="#frame-2">Team verification/)
  assert.doesNotMatch(html, /Builder approval/)
})
