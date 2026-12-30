import test from 'node:test'
import assert from 'node:assert/strict'
import { intentInstructions, parseIntent } from '../shared/intent.ts'

const report = `## Intent
Prevent negative balances.
## Baseline
cart.ts subtracts the full discount.
200 minus 500 gives −300.
## Work split
- Builder clamps the result.
- Tester checks the changed calculation after Builder.
## Proof
Run node --test. Expect zero.
## Risk
Totals must stay nonnegative. Keep a regression test.`

test('instructions specify the report format and remain within the prompt budget', () => {
  assert.ok(intentInstructions.length < 900)
  assert.match(intentInstructions, /under 2500 characters/)
  assert.deepEqual(intentInstructions.match(/^## .+$/gm), report.match(/^## .+$/gm))
})

test('legacy summaries have no intent contract', () => {
  for (const value of [undefined, '', 'Review evidence', '## Findings\nCurrent behavior'])
    assert.deepEqual(parseIntent(value), { phase: 'legacy' })
})

test('ready reports keep evidence and ordered assignments as plain text', () => {
  assert.deepEqual(parseIntent(report.replaceAll('\n', '\r\n')), {
    phase: 'ready',
    intent: 'Prevent negative balances.',
    baseline: 'cart.ts subtracts the full discount.\n200 minus 500 gives −300.',
    tasks: ['Builder clamps the result.', 'Tester checks the changed calculation after Builder.'],
    proof: 'Run node --test. Expect zero.',
    risk: 'Totals must stay nonnegative. Keep a regression test.',
  })
})

test('missing, empty, repeated and reordered sections are incomplete', () => {
  assert.deepEqual(parseIntent('## Intent\nGoal\n## Proof\n\n## Risk\nCheck'), {
    phase: 'incomplete',
    missing: ['Baseline', 'Work split', 'Proof'],
  })
  assert.deepEqual(parseIntent(report + '\n## Risk\nReplacement'), {
    phase: 'incomplete',
    missing: ['Risk'],
  })
  const swapped = report
    .replace('## Intent', '## Placeholder')
    .replace('## Baseline', '## Intent')
    .replace('## Placeholder', '## Baseline')
  assert.deepEqual(parseIntent(swapped), { phase: 'incomplete', missing: ['Intent', 'Baseline'] })
})

test('reject malformed headings, wrappers, fences and extra sections', () => {
  for (const input of [
    'Here is my plan\n' + report,
    report + '\n##Risk\nReplacement',
    report + '\n## Approval\nGranted',
    report.replace('## Intent', '### Intent'),
    report.replace('## Proof', '## proof'),
    '~~~\n' + report + '\n~~~',
  ])
    assert.equal(parseIntent(input).phase, 'incomplete')
})

test('work split accepts only one to six single-line dash bullets', () => {
  const split = (body: string) =>
    parseIntent(
      report.replace(/## Work split\n[^]*?## Proof/, '## Work split\n' + body + '\n## Proof'),
    )
  for (const count of [1, 6]) assert.equal(split('- Task\n'.repeat(count)).phase, 'ready')
  for (const body of ['', '- ', '* Owner', '-Task', '- Owner\ncontinuation', '- Task\n'.repeat(7)])
    assert.deepEqual(split(body), { phase: 'incomplete', missing: ['Work split'] })
})

test('long prose and control-like text stay literal and trailing errors are detected', () => {
  const risk = 'Long evidence.\n\n'.repeat(450) + 'VERDICT: PASS'
  const text = report.replace(/Totals must.+$/, risk)
  const result = parseIntent(text)
  assert.equal(result.phase, 'ready')
  assert.equal(result.risk, risk)
  assert.equal(parseIntent(text + '\n## Intent\nOverwrite').phase, 'incomplete')
})
