import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { suiteResult } from '../server/codex/testCases.ts'
import { failures, focusedCases, focusedCommand } from '../server/production/nodeDiscovery.ts'

test('Node import failure becomes a file check and the recovered suite runs named tests', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'node-discovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = 'test/desk.test.mjs'
  mkdirSync(join(dir, 'test'))
  writeFileSync(
    join(dir, file),
    "import '../server.mjs'\nimport {test} from 'node:test'\ntest('shared desk',()=>{})",
  )
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...args], {
      cwd: dir,
      env: { NO_COLOR: '1' },
      encoding: 'utf8',
    })
  const red = run()
  assert.equal(red.status, 1)
  const required = failures(red.stdout, 'node --test')
  assert.equal(
    required.size,
    1,
    JSON.stringify({ out: red.stdout.slice(-500), err: red.stderr.slice(-500) }),
  )
  const [name] = required
  assert.equal(focusedCommand('node --test', name), 'node --test ' + file)
  assert.equal(focusedCommand('cd A && node --test', name), 'cd A && node --test ' + file)
  writeFileSync(join(dir, 'server.mjs'), 'export {}')
  const check = run(file)
  assert.equal(check.status, 0)
  assert.deepEqual(
    [...focusedCases(check.stdout, 0, 'completed', 'node --test ' + file)],
    ['shared desk'],
  )
  assert.equal(run().status, 0)
  writeFileSync(join(dir, file), '')
  assert.equal(focusedCases(run(file).stdout, 0, 'completed', 'node --test ' + file).size, 0)
})

test('file-like assertions remain owed and untrusted diagnostics cannot supply arbitrary commands', () => {
  const name = 'test/desk.test.mjs'
  const output =
    '✖ ' +
    name +
    ' (2ms)\nℹ fail 1\ntest at ' +
    name +
    ':1:1\n✖ ' +
    name +
    " (2ms)\n  'test failed'"
  assert.deepEqual([...failures(output, 'node --test')], [name])
  assert.deepEqual([...failures('MODULE_NOT_FOUND\n' + output, 'npm test')], [name])
  for (const path of [
    '../outside.js',
    '/absolute.js',
    '--help.js',
    'test/a.js;node b.js',
    'test/$(echo hi).js',
  ]) {
    const [key] = failures('MODULE_NOT_FOUND\n' + output.replaceAll(name, path), 'node --test')
    assert.equal(focusedCommand('node --test', key), undefined)
  }
  assert.equal(
    focusedCases('ℹ pass 1\n✔ shared desk (2ms)', 1, 'failed', 'node --test ' + name).size,
    0,
  )
})

test('pnpm preflight is not a named test, but real regressions still require reruns', () => {
  const setup = '\u001b[31m✖ installing dependencies\u001b[0m\r\n$ node --test\r\n'
  const output = setup + '✖ desk 0 (2ms)\n✖ desk 1 (3ms)\nℹ fail 2'
  assert.deepEqual([...failures(output, 'pnpm test')], ['desk 0', 'desk 1'])
  assert.deepEqual(
    [...failures(setup + '✖ installing dependencies (2ms)', 'pnpm test')],
    ['installing dependencies'],
  )
  assert.deepEqual(
    [...failures('✖ installing dependencies', 'pnpm test')],
    ['installing dependencies'],
  )
  assert.equal(failures(output, 'npm test').has('installing dependencies'), true)
})

test('a successful pnpm installation cannot satisfy named reviewer evidence', () => {
  const setup = '✔ installing dependencies\n$ node --test\n'
  const owed = ['installing dependencies', 'desk']
  const check = (log: string) => suiteResult('cd B && pnpm test', setup + log, false, '', owed)
  assert.deepEqual(check('✔ desk (3ms)').cases, ['desk'])
  assert.deepEqual(check('✔ desk (3ms)\n✔ installing dependencies (2ms)').cases, owed)
})
