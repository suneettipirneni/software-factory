import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runnerAvailability } from '../server/codex/availability.ts'

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-probe-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const binary = join(cwd, 'test codex')
  function install(script: string) {
    writeFileSync(
      binary,
      '#!/bin/sh\n[ "$#" = 1 ] && [ "$1" = "--version" ] || exit 99\necho check >> calls\n' +
        script +
        '\n',
      { mode: 0o700 },
    )
  }
  return {
    ...runnerAvailability(cwd, binary),
    install,
    calls: () => readFileSync(join(cwd, 'calls'), 'utf8'),
  }
}

test('probe caches absence, deduplicates refresh and invalidates a previously working CLI', async (t) => {
  const { check, install, calls } = fixture(t)
  const missing = await check()
  assert.match(missing.phase === 'unavailable' ? missing.reason : '', /not found/)
  install('echo "codex-cli fixture"')
  assert.deepEqual(await check(), missing)
  const fresh = check(true)
  assert.equal(check(), fresh)
  assert.equal(check(true), fresh)
  assert.deepEqual(await fresh, { phase: 'ready', version: 'codex-cli fixture' })
  install('echo private-diagnostic >&2; exit 7')
  assert.equal((await check()).phase, 'ready')
  const failure = await check(true)
  assert.deepEqual(failure, { phase: 'unavailable', reason: 'Codex CLI exited with code 7.' })
  assert.deepEqual(await check(), failure)
  assert.equal(calls(), 'check\ncheck\n')
})

test('probe rejects empty, multiline and oversized output, then recovers', async (t) => {
  const { check, install } = fixture(t)
  for (const script of [
    'exit 0',
    'echo first; echo second',
    'printf "%5000s" x',
    'printf "%5000s" x >&2',
  ]) {
    install(script)
    const status = await check(true)
    assert.match(
      status.phase === 'unavailable' ? status.reason : '',
      script.includes('5000') ? /size limit/ : /invalid version/,
    )
  }
  install('echo codex-cli; echo private-diagnostic >&2')
  assert.deepEqual(await check(true), { phase: 'ready', version: 'codex-cli' })
})

test('probe bounds a hanging process and releases the in-flight slot', async (t) => {
  const { check, install } = fixture(t)
  install('exec /bin/sleep 10')
  const result = await check()
  assert.match(result.phase === 'unavailable' ? result.reason : '', /timed out/)
  install('echo ok')
  assert.equal((await check(true)).phase, 'ready')
})
