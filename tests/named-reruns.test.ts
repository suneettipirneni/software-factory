import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { guardReview, checkTests } from '../server/codex/testGuard.ts'
import { symlinkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { results, briefing } from '../server/codex/loop.ts'
import { verificationProblem } from '../server/codex/verification.ts'
import type { Goal, Step } from '../shared/loops.ts'
import { suiteRetries } from '../shared/rechecks.ts'

function goal(): Goal {
  return {
    id: 'cart',
    repo: 'shop',
    title: 'Price',
    cycle: 1,
    steps: [],
    feedback: [],
    checks: ['Clamp'],
    instructions: 'Check price',
    next: 'Tester',
    budget: 4,
    started: 1,
    write: false,
    status: 'running',
    note: '',
  }
}

function run(g: Goal, output: string, exit: number, command = 'node --test cart.test.mjs') {
  const id = g.steps.length + 1
  const step: Step = {
    id,
    job: 'test-' + id,
    role: 'Tester',
    cycle: g.cycle,
    started: id,
    prompt: '',
    commands: [],
    failed: 0,
    files: [],
  }
  g.steps.push(step)
  const events = [
    {
      type: 'command_execution',
      command,
      aggregated_output: output,
      exit_code: exit,
      status: 'completed',
    },
    { type: 'agent_message', text: 'Ran the suite' },
  ].map((item) => JSON.stringify({ type: 'item.completed', item }))
  results({ events, outcome: 'completed' }, step, g.repo, g)
  return step
}

function verdict(g: Goal) {
  return verificationProblem(g, {
    ...g.steps.at(-1)!,
    job: 'review',
    role: 'Reviewer',
    summary: 'VERDICT: PASS',
  })
}

for (const reporter of ['spec', 'tap'])
  test('real Node ' + reporter + ' rerun cannot skip, rename or delete a failed assertion', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-rerun-'))
    try {
      const g = goal()
      function suite(extra: string, exit: number) {
        writeFileSync(
          join(dir, 'cart.test.mjs'),
          "import test from 'node:test';import assert from 'node:assert/strict';test('normal price',()=>{});" +
            extra,
        )
        const args = ['--test', '--test-reporter=' + reporter, 'cart.test.mjs']
        const p = spawnSync(process.execPath, args, {
          cwd: dir,
          encoding: 'utf8',
          env: { PATH: process.env.PATH },
        })
        assert.equal(p.status, exit, p.stderr + p.stdout)
        run(g, p.stdout, exit, 'node ' + args.join(' '))
      }
      suite("test('clamps excess',()=>assert.equal(-1,0))", 1)
      for (const next of ["test.skip('clamps excess',()=>{})", "test('renamed',()=>{})", '']) {
        const snapshot = structuredClone(g)
        g.cycle++
        suite(next, 0)
        assert.equal(g.steps.at(-1)?.verification?.state, 'incomplete')
        assert.equal(suiteRetries(g)[0].phase, 'required', next)
        assert.match(verdict(g) ?? '', /clamps excess/)
        assert.match(briefing(g), /clamps excess/)
        Object.assign(g, snapshot)
      }
      g.cycle++
      suite("test('clamps excess',()=>assert.equal(0,0))", 0)
      assert.equal(verdict(g), undefined)
      assert.equal(suiteRetries(g)[0].phase, 'cleared')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

test('successive failures survive restart and require one complete clean invocation', () => {
  const g = goal()
  run(g, '✖ first (1ms)\n1 failed', 1)
  g.cycle++
  run(g, '✖ second (2ms)\n1 failed', 1)
  const copy: Goal = JSON.parse(JSON.stringify(g))
  copy.cycle++
  run(copy, '✔ first (1ms)\n1 passed', 0)
  run(copy, '✔ second (2ms)\n1 passed', 0)
  const pending = suiteRetries(copy)[0]
  assert.equal(pending.phase, 'required')
  assert.deepEqual(pending.cases, ['first', 'second'])
  assert.deepEqual(pending.missing, ['first'])
  assert.equal(pending.incomplete?.cycle, 3)
  run(copy, '✔ first (2ms)\n✔ second (3ms)\n2 passed', 0)
  assert.equal(suiteRetries(copy)[0].phase, 'cleared')
})
test('skipped duplicates and TODO results cannot stand in for a named pass', () => {
  for (const result of [
    '✔ A (2ms)\n﹣ A (3ms) # SKIP',
    'ok 1 - A\nok 2 - A # TODO',
    'ok 1 - A # SKIP',
  ]) {
    const g = goal()
    run(g, 'not ok 1 - A\n# fail 1', 1)
    g.cycle++
    run(g, result + '\nok 3 - B\n# pass 1', 0)
    assert.equal(suiteRetries(g)[0].phase, 'required', result)
  }
})
test('pytest identifiers match exact parameters and do not retain unrelated passing names', () => {
  const g = goal()
  run(g, 'test_cart.py::test_price[0] FAILED [100%]\n1 failed', 1, 'pytest -v')
  g.cycle++
  run(g, 'test_cart.py::test_price[1] PASSED [100%]\n1 passed', 0, 'pytest -v')
  assert.equal(suiteRetries(g)[0].phase, 'required')
  const checked = run(
    g,
    'test_cart.py::test_price[0] PASSED [50%]\ntest_cart.py::test_price[1] PASSED [100%]\n2 passed',
    0,
    'pytest -v',
  )
  assert.deepEqual(checked.suites?.[0].cases, ['test_cart.py::test_price[0]'])
  assert.equal(suiteRetries(g)[0].phase, 'cleared')
})
test('an oversized failure set cannot be cleared by passing only the retained prefix', () => {
  const g = goal()
  const names = Array.from({ length: 65 }, (_, i) => 'test ' + i)
  run(g, names.map((n) => '✖ ' + n).join('\n'), 1)
  g.cycle++
  run(
    g,
    names
      .slice(0, 64)
      .map((n) => '✔ ' + n)
      .join('\n'),
    0,
  )
  assert.equal(suiteRetries(g)[0].phase, 'required')
  assert.match(verdict(g) ?? '', /Too many failed/)
})

test('Builder failures need independent verification even after a green local retry', () => {
  const g = goal()
  const builder: Step = {
    id: 1,
    job: 'build',
    role: 'Builder',
    cycle: 1,
    agent: 'Morgan',
    started: 1,
    prompt: '',
    commands: [],
    failed: 0,
    files: [],
  }
  const command = 'node --test cart.test.mjs'
  const events = ['✖ clamp\nℹ fail 1', '✔ clamp'].map((aggregated_output, i) =>
    JSON.stringify({
      type: 'item.completed',
      item: {
        type: 'command_execution',
        command,
        aggregated_output,
        status: 'completed',
        exit_code: i ? 0 : 1,
      },
    }),
  )
  g.steps.push(builder)
  results({ events, outcome: 'completed' }, builder, g.repo, g)
  assert.match(briefing(g), /Failed suite · "node --test cart.test.mjs".*Morgan/)
  run(g, '✔ other', 0)
  assert.match(verdict(g) ?? '', /clamp/)
  const resumed: Goal = JSON.parse(JSON.stringify(g))
  resumed.cycle++
  run(resumed, '✔ clamp', 0, 'node --test other.mjs')
  assert.match(verdict(resumed) ?? '', /clamp/)
  resumed.cycle++
  run(resumed, '✔ clamp', 0)
  assert.equal(verdict(resumed), undefined)
  const retry = suiteRetries(resumed)[0]
  assert.equal(retry.failure.job, 'build')
  assert.equal(retry.phase, 'cleared')
})

test('a regression found during review returns to Builder and must pass in a later Tester job', () => {
  const g = goal()
  run(g, '✔ normal', 0)
  const review: Step = {
    id: 2,
    job: 'review-1',
    role: 'Reviewer',
    cycle: 1,
    agent: 'Ada',
    started: 2,
    prompt: '',
    commands: [],
    failed: 0,
    files: [],
  }
  const command = 'node --test cart.test.mjs'
  const events = [
    {
      type: 'command_execution',
      command,
      aggregated_output: '✖ negative discount\n-10 !== 0\nℹ fail 1',
      exit_code: 1,
      status: 'completed',
    },
    ...Array.from({ length: 6 }, () => ({
      type: 'command_execution',
      command: 'ls',
      exit_code: 0,
      status: 'completed',
    })),
    { type: 'agent_message', text: 'VERDICT: PASS' },
  ].map((item) => JSON.stringify({ type: 'item.completed', item }))
  results({ events, outcome: 'completed' }, review, g.repo, g)
  assert.match(verificationProblem(g, review) ?? '', /Reviewer/)
  g.steps.push(review)
  g.cycle++
  const resumed: Goal = JSON.parse(JSON.stringify(g))
  run(resumed, '✔ normal', 0)
  assert.match(verdict(resumed) ?? '', /negative discount/)
  const prompt = briefing({ ...resumed, next: 'Builder' })
  assert.match(prompt, /Failed suite · "node --test cart.test.mjs".*Ada/)
  assert.match(prompt, /-10 !== 0/)
  resumed.cycle++
  run(resumed, '✔ negative discount', 0)
  assert.equal(verdict(resumed), undefined)
  const retry = suiteRetries(resumed)[0]
  assert.equal(retry.phase, 'cleared')
  assert.equal(retry.failure.job, review.job)
})

const appendFailure = String.raw`/bin/zsh -lc "echo \"test('discount exceeds subtotal',()=>assert.equal(net(200,250),0))\" >> price.test.mjs && node --test price.test.mjs"`
test('a Builder append is never required to rerun the named Node test', () => {
  const g = goal()
  const builder = run(g, '✖ discount exceeds subtotal (1.055ms)\nℹ fail 1', 1, appendFailure)
  builder.role = 'Builder'
  assert.equal(builder.commands[0], appendFailure)
  assert.equal(suiteRetries(g)[0].command, 'node --test price.test.mjs')
  assert.match(briefing(g), /Failed suite · "node --test price.test.mjs"/)
  for (const command of [
    'node --test renamed.mjs',
    'node --test price.test.mjs --test-only',
    appendFailure,
  ]) {
    run(g, '✔ discount exceeds subtotal', 0, command)
    assert.equal(suiteRetries(g)[0].phase, 'required')
  }
  const resumed: Goal = JSON.parse(JSON.stringify(g))
  const rerun = "/bin/zsh -lc 'node --test price.test.mjs'"
  run(resumed, '✔ discount exceeds subtotal # SKIP', 0, rerun)
  assert.equal(suiteRetries(resumed)[0].phase, 'required')
  run(resumed, '✔ discount exceeds subtotal (0.15ms)', 0, rerun)
  assert.equal(suiteRetries(resumed)[0].phase, 'cleared')
})
test('only a single literal append to the tested file with named failures can be separated', () => {
  for (const cmd of [
    appendFailure.replace('echo', 'echo $VALUE'),
    appendFailure.replace('echo', 'cd src && echo'),
    appendFailure.replace('>> price', '>> other'),
    appendFailure.replace(' && node', ' && false && node'),
    appendFailure.replace(' && node', ' ; node'),
    appendFailure.replace('net', '$(whoami)'),
    appendFailure.replace('mjs"', 'mjs | cat"'),
  ]) {
    const g = goal()
    run(g, '✖ regression', 1, cmd)
    assert.ok(suiteRetries(g).every((s) => s.command !== 'node --test price.test.mjs'))
  }
  const g = goal()
  run(g, 'No output', 1, appendFailure)
  assert.equal(suiteRetries(g)[0].command, appendFailure)
})

test('same named passing case with its assertion removed requires human signoff', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-assertion-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const g = goal()
  g.testGuard = { phase: 'watching', files: [] }
  const workspace = { cwd: dir, check: () => {} }
  for (const body of ["throw Error('negative price')", '']) {
    writeFileSync(
      join(dir, 'cart.test.mjs'),
      "import test from 'node:test';test('clamp',()=>{" + body + '})',
    )
    const p = spawnSync(process.execPath, ['--test', 'cart.test.mjs'], {
      cwd: dir,
      encoding: 'utf8',
      env: {},
    })
    assert.equal(p.status, body ? 1 : 0)
    const step = run(g, p.stdout, p.status!)
    guardReview(g, step, workspace)
    if (body) assert.equal(g.testGuard.phase, 'watching')
  }
  assert.equal(suiteRetries(g)[0]?.phase, 'cleared')
  assert.equal(verdict(g), undefined)

  g.status = 'review'
  guardReview(g, g.steps.at(-1)!, workspace)
  assert.deepEqual(g.testGuard, { phase: 'held', reason: 'changed', path: 'cart.test.mjs' })
  assert.match(g.note, /assertions/)
})

test('original fingerprint survives checkpoint, repeated failure and late changes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-guard-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'cart.test.mjs')
  const workspace = { cwd: dir, check: () => {} }
  const g = goal()
  const red = run(g, '✖ clamp (1ms)\nℹ fail 1', 1)
  const green = run(g, '✔ clamp (1ms)\nℹ pass 1', 0)
  writeFileSync(file, 'original')
  const start = checkTests({ phase: 'watching', files: [] }, red, false, workspace)
  const pass = checkTests(JSON.parse(JSON.stringify(start)), green, false, workspace)
  const review = { ...green, role: 'Reviewer' as const, suites: [] }
  assert.equal(checkTests(pass, review, true, workspace).phase, 'verified')
  writeFileSync(file, 'modified')
  const held = checkTests(pass, review, true, workspace)
  assert.equal(held.phase, 'held')
  assert.deepEqual(checkTests(start, red, false, workspace), held)
  writeFileSync(file, 'original')
  assert.equal(checkTests(held, review, true, workspace), held)
  assert.equal(
    checkTests(start, review, true, {
      cwd: dir,
      check() {
        throw Error()
      },
    }).phase,
    'held',
  )
})

test('unsupported paths and oversized files route to inspection without exposing contents', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-guard-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'large.js'), Buffer.alloc(524289))
  symlinkSync('large.js', join(dir, 'link.js'))
  for (const path of [
    'large.js',
    'link.js',
    '../cart.test.mjs',
    '/tmp/cart.js',
    '.env.js',
    'missing.js',
  ]) {
    const red = run(goal(), '✖ clamp (1ms)\nℹ fail 1', 1, 'node --test ' + path)
    assert.deepEqual(
      checkTests({ phase: 'watching', files: [] }, red, false, { cwd: dir, check: () => {} }),
      { phase: 'held', reason: 'unavailable' },
      path,
    )
  }
})

test('a checkout recheck cannot reuse passing named tests from the superseded review', () => {
  const g = goal()
  g.baselinePolicy = 'observed-v2'
  run(g, '✖ clamp (1ms)\nℹ fail 1', 1)
  const pass = run(g, '✔ clamp (1ms)\nℹ pass 1', 0)
  assert.equal(suiteRetries(g)[0].phase, 'cleared')
  g.steps.push({ ...pass, job: 'review', role: 'Reviewer', id: 3, suites: [] })
  g.verificationRetry = { job: 'review', cycle: 1 }
  assert.equal(suiteRetries(g)[0].phase, 'required')
  run(g, '✔ other (1ms)\nℹ pass 1', 0)
  assert.equal(suiteRetries(g)[0].phase, 'required')
  run(g, '✔ clamp (1ms)\nℹ pass 1', 0)
  assert.equal(suiteRetries(g)[0].phase, 'cleared')
})
