import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const mutations = [
  [
    'Decide',
    'workflow.ts',
    "!skills['project-goals'].includes(ticket.goal)",
    'false',
    'invented project goal',
  ],
  ['Enforce', 'contracts.ts', 'node --test|', 'node --test(?: && true)?|', 'masked failure'],
  ['Split', 'contracts.ts', '.size === 4', '.size >= 3', 'reused reviewer'],
  [
    'Land',
    'workflow.ts',
    'backlog: { research:',
    "backlog: { pass: 'queued', research:",
    'unreviewed patch',
  ],
  ['Improve', 'workflow.ts', 'return score > 0', 'return score >= 0', 'adopted tie'],
]
function run(mutation?: object) {
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  if (mutation) env.FACTORY_MUTATION = JSON.stringify(mutation)
  const result = spawnSync(
    process.execPath,
    [
      '--experimental-strip-types',
      ...(mutation ? ['--import', './tests/fixtures/mutate-production.mjs'] : []),
      '--test',
      '--test-reporter=tap',
      'tests/production-guards.test.ts',
    ],
    { encoding: 'utf8', env, timeout: 30000 },
  )
  assert.ifError(result.error)
  return result
}
test('Production guard suite starts green', () => {
  const baseline = run()
  assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr)
  assert.match(baseline.stdout, /# pass [1-9]/)
})
for (const [index, [step, file, before, after, bug]] of mutations.entries()) {
  test('Mutation ' + (index + 1) + ' ' + step + ' guard detects ' + bug, () => {
    const result = run({ file, before, after })
    assert.equal(result.status, 1, result.stdout + result.stderr)
    // A broken import, syntax error, timeout or unrelated failure is not a kill.
    assert.match(result.stdout, new RegExp('not ok [0-9]+ - ' + step + ' '))
    assert.match(result.stdout, /ERR_ASSERTION/)
  })
}
