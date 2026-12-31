import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  cancelLanding,
  confirmLanded,
  createLanding,
  enqueueLanding,
  exportLanding,
  prepareLanding,
  recordLanding,
} from '../server/production/lander.ts'
import {
  landingPlatforms,
  type LandingState,
  type LandingReceipt,
} from '../shared/production/lander.ts'

function fixture(t: TestContext, ids = ['a']) {
  const dir = mkdtempSync(join(tmpdir(), 'landing-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'repo')
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
  execFileSync('git', ['init', '-q', root])
  writeFileSync(
    join(root, 'probe.test.cjs'),
    "const fs=require('node:fs');require('node:assert')(!fs.existsSync('broken'));console.log('tested '+fs.readFileSync('a','utf8'))",
  )
  git('add', '.')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@localhost', 'commit', '-qm', 'start')
  const base = git('rev-parse', 'HEAD')
  const candidate = (id: string) => ({
    base,
    title: id,
    verify: 'node --test',
    id,
    patch:
      'diff --git a/' +
      id +
      ' b/' +
      id +
      '\nnew file mode 100644\n--- /dev/null\n+++ b/' +
      id +
      '\n@@ -0,0 +1 @@\n+' +
      id +
      '\n',
  })
  const state = ids.reduce((s, id) => enqueueLanding(s, candidate(id)), createLanding())
  function run(state: LandingState) {
    const path = join(dir, 'check.mjs')
    writeFileSync(path, exportLanding(root, state))
    const result = spawnSync(process.execPath, [path, '--', ...state.active!.verify.split(' ')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.ok(result.stdout, result.stderr)
    const receipt = JSON.parse(result.stdout) as LandingReceipt
    assert.equal(receipt.exitCode, result.status)
    assert.equal(receipt.platform, process.platform)
    return receipt
  }
  return { state, root, base, git, candidate, run }
}

// Simulations exercise routing only. The runner executions below record
// actual evidence for the current host, never for another operating system.
function simulated(s: LandingState, platform: LandingReceipt['platform'] = 'linux', exitCode = 0) {
  return {
    batchId: s.active!.id,
    commit: s.active!.commit,
    platform,
    exitCode,
    command: JSON.stringify(['--', ...s.active!.verify.split(' ')]),
    durationMs: 1,
    output: exitCode ? '# fail 1' : '# pass 1',
  }
}
function pass(root: string, state: LandingState) {
  const batch = state.active!
  for (const platform of landingPlatforms)
    if (!batch.checks.some((c) => c.platform === platform))
      state = recordLanding(root, state, simulated(state, platform), true)
  return state
}

test('real export checks exact synthetic snapshot and leaves staged and unstaged changes alone', (t) => {
  const { state, root, base, git, run } = fixture(t)
  writeFileSync(join(root, 'dirty'), 'staged')
  git('add', 'dirty')
  writeFileSync(join(root, 'dirty'), 'unstaged')
  const before = readFileSync(join(root, '.git', 'index'))
  const checking = prepareLanding(root, state)
  assert.equal(git('rev-parse', checking.active!.commit + '^'), base)
  const receipt = run(checking)
  assert.equal(receipt.exitCode, 0)
  assert.match(receipt.output, /tested a/)
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.deepEqual(readFileSync(join(root, '.git', 'index')), before)
  assert.equal(readFileSync(join(root, 'dirty'), 'utf8'), 'unstaged')
  const partial = recordLanding(root, JSON.parse(JSON.stringify(checking)), receipt, true)
  assert.equal(partial.phase, 'checking')
  assert.equal(partial.active!.checks.length, 1)
  assert.throws(() => recordLanding(root, partial, receipt, true), /Duplicate/)
})

test('real failure splits recursively, retries combined survivors, requires manual fast-forward', (t) => {
  const { state, root, base, git, run } = fixture(t, ['a', 'broken', 'b', 'c'])
  let s = prepareLanding(root, state)
  assert.deepEqual(s.active!.candidateIds, ['a', 'broken', 'b'])
  const failed = run(s)
  assert.equal(failed.exitCode, 1)
  s = recordLanding(root, s, failed, true)
  assert.deepEqual(s.active!.candidateIds, ['a', 'broken'])
  s = recordLanding(root, s, simulated(s, 'linux', 1), true)
  assert.deepEqual(s.active!.candidateIds, ['a'])
  s = pass(root, s)
  const first = s.tip
  assert.equal(s.active!.base, first)
  s = recordLanding(root, s, simulated(s, 'linux', 1), true)
  assert.deepEqual(
    s.returned.map((c) => c.id),
    ['broken'],
  )
  assert.deepEqual(s.active!.candidateIds, ['b'])
  assert.equal(s.active!.base, first)
  s = pass(root, s)
  assert.equal(s.phase, 'ready')
  assert.equal(git('rev-parse', s.tip + '^'), first)
  assert.equal(git('diff', '--name-only', base, s.tip!), 'a\nb')
  assert.throws(() => confirmLanded(root, s, s.tip!), /checkout changed/)
  git('merge', '--ff-only', s.tip!)
  assert.throws(() => confirmLanded(root, s, first!), /Stale/)
  s = confirmLanded(root, s, s.tip!)
  assert.equal(s.phase, 'landed')
  s = prepareLanding(root, s)
  assert.deepEqual(s.active!.candidateIds, ['c'])
  assert.equal(s.active!.base, git('rev-parse', 'HEAD'))
})

test('cancel, restart and reject malformed, mismatched, untrusted and stale receipts', (t) => {
  const { state, root, git, candidate } = fixture(t)
  assert.throws(() => prepareLanding(root, createLanding()), /No queued/)
  assert.throws(() => enqueueLanding(state, candidate('a')), /Already/)
  assert.throws(
    () => enqueueLanding(state, { ...candidate('b'), base: 'f'.repeat(40) }),
    /different commit/,
  )
  const first = prepareLanding(root, state)
  const receipt = simulated(first)
  assert.throws(() => prepareLanding(root, first), /Cannot/)
  assert.throws(() => recordLanding(root, first, receipt, false), /trust/)
  assert.throws(() => recordLanding(root, first, { ...receipt, platform: 'bsd' }, true))
  assert.throws(() => recordLanding(root, first, { ...receipt, command: '["--","true"]' }, true))
  for (const output of ['', 'unverified', 'ℹ tests 0', 'ℹ fail 1']) {
    assert.throws(() => recordLanding(root, first, { ...receipt, output }, true), /test output/)
  }
  const partial = recordLanding(root, first, receipt, true)
  assert.throws(
    () =>
      recordLanding(
        root,
        partial,
        { ...receipt, platform: 'darwin', command: '["--","npm","test"]' },
        true,
      ),
    /same command/,
  )
  const cancelled = cancelLanding(partial)
  assert.throws(() => recordLanding(root, cancelled, receipt, true), /Cannot/)
  const retry = prepareLanding(root, cancelled)
  assert.throws(() => recordLanding(root, retry, receipt, true), /Stale/)
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=test@localhost',
    'commit',
    '--allow-empty',
    '-qm',
    'moved',
  )
  assert.throws(() => recordLanding(root, retry, simulated(retry), true), /checkout changed/)
  assert.throws(() => exportLanding(root, retry), /checkout changed/)
  assert.deepEqual(cancelLanding(cancelLanding(retry)).queue, [])
})

test('patch conflicts isolate the incompatible winner without mutating checked files', (t) => {
  const { state, root, git, candidate } = fixture(t)
  const invalid = enqueueLanding(createLanding(), { ...candidate('bad'), patch: 'not a patch' })
  assert.equal(prepareLanding(root, invalid).phase, 'failed')
  const queued = enqueueLanding(state, { ...candidate('b'), patch: candidate('a').patch })
  const s = pass(root, prepareLanding(root, queued))
  assert.equal(s.phase, 'ready')
  assert.deepEqual(
    s.returned.map((c) => c.id),
    ['b'],
  )
  assert.equal(git('status', '--porcelain'), '')
  const single = prepareLanding(root, state)
  const failed = recordLanding(root, single, simulated(single, 'linux', 1), true)
  assert.equal(failed.phase, 'failed')
  assert.throws(() => enqueueLanding(failed, candidate('a')), /Already/)
  assert.equal(prepareLanding(root, enqueueLanding(failed, candidate('retry'))).phase, 'checking')
})

test('a detached checkout at the same commit cannot submit results for the target branch', (t) => {
  const { state, root, git } = fixture(t)
  const checking = prepareLanding(root, state)
  git('checkout', '--detach', '-q', 'HEAD')
  assert.throws(() => recordLanding(root, checking, simulated(checking), true), /target branch/)
})

test('export with a setup step that rewrites a tracked file emits no passing receipt', (t) => {
  const { root, state } = fixture(t)
  const script = join(root, 'check.mjs')
  writeFileSync(script, exportLanding(root, prepareLanding(root, state)))
  const result = spawnSync(
    process.execPath,
    [
      script,
      '--setup',
      'node',
      '-e',
      "require('fs').writeFileSync('a','changed')",
      '--',
      'node',
      '--test',
    ],
    { encoding: 'utf8' },
  )
  assert.notEqual(result.status, 0)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /exact unmodified landing commit/)
})

test('only an identical FIFO prefix lands, followed by the next approved suite on the confirmed base', (t) => {
  const { state, root, git, run, candidate } = fixture(t, ['a', 'b'])
  const verify = 'node --test probe.test.cjs'
  let s = enqueueLanding(state, { ...candidate('c'), verify })
  s = enqueueLanding(s, candidate('d'))
  for (const [ids, required] of [
    [['a', 'b'], 'node --test'],
    [['c'], verify],
    [['d'], 'node --test'],
  ] as const) {
    s = prepareLanding(root, s)
    assert.deepEqual(s.active!.candidateIds, ids)
    assert.equal(s.active!.verify, required)
    assert.equal(s.active!.base, git('rev-parse', 'HEAD'))
    assert.ok(exportLanding(root, s).includes('// node check.mjs -- ' + required + '\n'))
    s = recordLanding(root, s, run(s), true)
    s = pass(root, s)
    git('merge', '--ff-only', s.tip!)
    s = confirmLanded(root, s, s.tip!)
  }
  assert.equal(s.queue.length, 0)
})

test('runner and importer reject a different passing suite before accepting the first receipt', (t) => {
  const { root, candidate, run } = fixture(t)
  assert.throws(() => enqueueLanding(createLanding(), { ...candidate('a'), verify: 'true' }))
  const narrow = prepareLanding(
    root,
    enqueueLanding(createLanding(), { ...candidate('a'), verify: 'node --test probe.test.cjs' }),
  )
  const script = join(root, 'check.mjs')
  writeFileSync(script, exportLanding(root, narrow))
  const wrong = spawnSync(
    process.execPath,
    [script, '--setup', 'node', '-e', 'process.exit(8)', '--', 'node', '--test'],
    { encoding: 'utf8' },
  )
  assert.notEqual(wrong.status, 0)
  assert.equal(wrong.stdout, '')
  assert.match(wrong.stderr, /approved test command/)
  const setupFailure = spawnSync(
    process.execPath,
    [script, '--setup', 'node', '-e', 'process.exit(8)', '--', 'node', '--test', 'probe.test.cjs'],
    { encoding: 'utf8' },
  )
  assert.notEqual(setupFailure.status, 0)
  assert.equal(setupFailure.stdout, '')
  const receipt = run(narrow)
  assert.throws(
    () => recordLanding(root, narrow, { ...receipt, command: '["--","node","--test"]' }, true),
    /approved test command/,
  )
  for (const output of [
    'command not found',
    '1 error in 0.10s',
    'ℹ tests 0',
    '# pass 1',
    '# tests 0\n# fail 1',
    'ERROR collecting tests\n1 error',
  ]) {
    assert.throws(
      () => recordLanding(root, narrow, { ...receipt, exitCode: 1, output }, true),
      /test output/,
    )
  }
  assert.equal(narrow.returned.length, 0)
  const partial = recordLanding(root, narrow, receipt, true)
  const platform = landingPlatforms.find((p) => p !== receipt.platform)!
  assert.throws(
    () =>
      recordLanding(
        root,
        partial,
        {
          ...receipt,
          platform,
          command: '["--setup","npm","ci","--","node","--test","probe.test.cjs"]',
        },
        true,
      ),
    /same command/,
  )
})

test('a measured regression splits, and a passed half keeps its strict timing and audit gates', (t) => {
  const { root, candidate } = fixture(t)
  const budget = { name: 'cold-start', maxMs: 200 }
  const first = enqueueLanding(createLanding(), { ...candidate('a'), budget, audit: true })
  const second = enqueueLanding(first, { ...candidate('b'), budget: { ...budget, maxMs: 250 } })
  let s = prepareLanding(root, second)
  const audit =
    Array.from({ length: 5 }, (_, i) => `ok ${i + 1} - Mutation ${i + 1} guard for ${i + 1}`).join(
      '\n',
    ) + '\n# pass 5\n# fail 0'
  const timings = (ms: number) =>
    [ms - 1, ms, ms + 1].map((value) => 'FACTORY_MS cold-start ' + value).join('\n') + '\n'
  const record = (output: string, platform: LandingReceipt['platform'] = 'linux') =>
    recordLanding(root, s, { ...simulated(s, platform), output }, true)
  assert.deepEqual(s.active!.budgets, [budget])
  assert.equal(s.active!.audit, true)
  assert.throws(() => record(audit), /timing samples/)
  assert.throws(() => record(timings(150) + '# pass 1'), /mutation audit/)
  s = record(timings(215) + audit)
  assert.match(s.history.at(-1)!.error!, /cold-start median 215 ms exceeds 200 ms/)
  assert.deepEqual(s.active!.candidateIds, ['a'])
  for (const platform of landingPlatforms) s = record(timings(200) + audit, platform)
  assert.deepEqual(s.active!.candidateIds, ['b'])
  assert.deepEqual(s.active!.budgets, [budget])
  assert.equal(s.active!.audit, true)
  assert.throws(() => record(timings(190) + '# pass 1'), /mutation audit/)
  s = record(timings(215) + audit)
  assert.equal(s.phase, 'ready')
  assert.deepEqual(s.passed, ['a'])
  assert.deepEqual(
    s.returned.map((c) => c.id),
    ['b'],
  )
})

test('the exported runner preserves actual mutation case names and timing lines for a constrained batch', (t) => {
  const { root, candidate, run } = fixture(t)
  const source = [
    "const test=require('node:test')",
    "for(let i=1;i<=5;i++) test('Mutation '+i+' guard for '+i,()=>require('node:assert')(i>0))",
    "for(const value of [190,200,215]) console.log('FACTORY_MS cold-start '+value)",
  ]
  const item = candidate('audit.test.cjs')
  const patch =
    item.patch.split('@@')[0] +
    '@@ -0,0 +1,3 @@\n' +
    source.map((line) => '+' + line + '\n').join('')
  const queued = enqueueLanding(createLanding(), {
    ...item,
    patch,
    verify: 'node --test audit.test.cjs',
    budget: { name: 'cold-start', maxMs: 200 },
    audit: true,
  })
  const state = prepareLanding(root, queued)
  const receipt = run(state)
  assert.equal(receipt.exitCode, 0)
  const checked = recordLanding(root, state, receipt, true)
  assert.equal(checked.active!.checks.length, 1)
})
