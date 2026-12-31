import assert from 'node:assert/strict'
import test from 'node:test'
import { proofTransition } from '../server/codex/workProof.ts'
import { convertItem } from '../server/codex/protocol.ts'
import { advance, results, briefing } from '../server/codex/loop.ts'
import { goalProgress, type Goal, type Step } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

function step(slot: number, cycle = 1): Step {
  return {
    id: slot + 1,
    job: 'job-' + slot + '-' + cycle,
    slot,
    cycle,
    role: slot === 2 ? 'Reviewer' : 'Tester',
    started: 0,
    commands: [],
    failed: 0,
    files: [],
    prompt: '',
  }
}
const cmd = (command: string, aggregated_output = '') => ({
  type: 'command_execution',
  command,
  exit_code: 0,
  status: 'completed',
  aggregated_output,
})
function completed(slot: number, items: object[], cycle = 1) {
  const s = step(slot, cycle)
  results(
    {
      outcome: 'completed',
      events: [
        ...items,
        { type: 'agent_message', text: slot === 2 ? 'Checked.\n  VERDICT: PASS  ' : 'I checked' },
      ].map((item) => JSON.stringify({ type: 'item.completed', item })),
    },
    s,
  )
  return s
}
function review(tests: Step[], budget = 1, reviewer = completed(2, [])) {
  const pipeline = freezeTeam(standard, [])
  const [, , tester, reviewerSlot] = pipeline.steps
  pipeline.steps = [tester, tester, reviewerSlot]
  const goal: Goal = {
    pipeline,
    checks: ['Pass'],
    write: false,
    budget,
    title: 'Check',
    repo: 'x',
    instructions: 'Verify',
    id: '1',
    started: 1,
    feedback: [],
    slot: 2,
    cycle: 1,
    next: 'Reviewer',
    status: 'running',
    note: '',
    steps: [...tests, step(2)],
  }
  assert.equal(advance(goal, reviewer), true)
  return goal
}
const first = completed(0, [cmd('pnpm test', '1 passed')])

test('no-op shell successes and empty or masked suites do not prove a Tester slot', () => {
  for (const [command, out] of [
    ['true'],
    [':'],
    ['/bin/zsh -lc \'echo "Tests passed"\''],
    ['cd app && ls'],
    ['pwd'],
    ['cat src/main.ts'],
    ['git status --short'],
    ['echo test && exit 0'],
    ['node -e "console.log(1)"'],
    ['pnpm test || true'],
    ['pnpm test | tail -5'],
    ['pnpm test; true'],
    ['pnpm test --help'],
    ['test true'],
    ['node --test', 'ℹ tests 0\nℹ pass 0\nℹ fail 0'],
    ['vitest run', 'No test files found, exiting with code 0'],
    ['pytest', 'collected 0 items'],
  ]) {
    const second = completed(1, [cmd(command, out)])
    const g = review([first, second])
    assert.equal(g.status, 'exhausted', command)
    assert.match(g.note, /Tester 2 · No (qualifying check|tests executed)/)
    assert.equal(goalProgress(g).checked, 1)
  }
})
test('silent checks, wrappers and a successful replacement for a failed attempt qualify', () => {
  for (const command of [
    'test -f ledger.mjs',
    'git diff --check',
    "/bin/zsh -lc 'cd app && pnpm test'",
    'python -c "import app; assert app.ready"',
    'node --check main.js',
    'pytest -v',
    'pnpm test && echo done',
  ]) {
    const old = completed(1, [{ ...cmd('test -f a'), exit_code: 1 }])
    const latest = completed(1, [cmd('ls'), cmd(command), cmd('pwd')])
    old.job = 'old'
    const g = review([first, old, latest])
    assert.equal(g.status, 'review', command)
    assert.deepEqual(goalProgress(g), { completed: 3, checked: 2, testers: 2 })
  }
})
test('unfinished, rejected and error-valued tools veto even explicit acceptance', () => {
  for (const extra of [
    { type: 'item.started', item: { id: 'z', type: 'command_execution' } },
    {
      type: 'item.completed',
      item: {
        type: 'mcp_tool_call',
        status: 'completed',
        tool: 'Check',
        result: { isError: true },
      },
    },
    { type: 'item.completed', item: { type: 'mcp_tool_call', status: 'failed', tool: 'Check' } },
    { type: 'item.completed', item: { ...cmd('pnpm test'), status: 'declined' } },
    {
      type: 'item.completed',
      item: convertItem({
        id: 'change',
        type: 'fileChange',
        status: 'failed',
        changes: [{ path: 'unapplied.ts', kind: { type: 'update' }, diff: '+new' }],
      }),
    },
  ]) {
    const tester = step(1)
    results(
      {
        outcome: 'completed',
        events: [
          { type: 'item.completed', item: cmd('pnpm test') },
          extra,
          { type: 'item.completed', item: { type: 'agent_message', text: 'Passed' } },
        ].map((e) => JSON.stringify(e)),
      },
      tester,
    )
    assert.equal(tester.failed, 1)
    assert.deepEqual(tester.files, [])
    assert.equal(review([first, tester]).status, 'exhausted')
  }
  const reviewer = completed(2, [
    { type: 'mcp_tool_call', status: 'completed', result: { success: false } },
  ])
  assert.match(
    review([first, completed(1, [cmd('pnpm test')])], 1, reviewer).note,
    /Reviewer · Tool failed/,
  )
})
test('new cycle clears previous progress, retains failure reasons and rejects reused job evidence', () => {
  const duplicate = { ...first, slot: 1 }
  assert.match(review([first, duplicate]).note, /reused another job/)
  const missing = completed(1, [cmd('echo fake')])
  const g = review([first, missing], 2)
  assert.equal(g.cycle, 2)
  assert.equal(goalProgress(g).checked, 0)
  assert.match(briefing(g), /No qualifying check/)
  assert.match(review([first, completed(1, [cmd('pnpm test')], 2)]).note, /Tester 2 has no attempt/)
})

test('a green shell exit cannot hide a reported test failure or stale journal', () => {
  for (const output of [
    'ℹ tests 2\nℹ pass 1\nℹ fail 1',
    'Tests: 1 failed, 1 passed',
    '=== 1 failed in 0.04s ===',
  ]) {
    const tester = completed(1, [cmd('pnpm test', output)])
    assert.match(review([first, tester]).note, /Runner reported failures/)
  }
  const second = completed(1, [cmd('pnpm test')])
  const prior = { ...second, cycle: 0 }
  assert.match(review([prior, first, second]).note, /prior cycle job/)
  const interrupted = step(1)
  results(
    {
      outcome: 'interrupted',
      events: [JSON.stringify({ type: 'item.completed', item: cmd('pnpm test', '1 passed') })],
    },
    interrupted,
  )
  assert.equal(interrupted.verification?.state, 'failed')
})

test('a detached or skipped command cannot qualify a tester even when the shell succeeds', () => {
  for (const command of [
    'pnpm test &',
    "/bin/zsh -lc 'pnpm test >/dev/null 2>&1 & echo started'",
    'pnpm test & wait',
    'npm test --dry-run --silent',
    'git rev-parse HEAD',
    'git ls-files',
    'git diff -- --check',
    'git diff --check --help',
    'git show HEAD',
    'git -C app status --porcelain',
    'if false; then npm test; fi',
  ]) {
    const second = completed(1, [cmd(command)])
    assert.equal(review([first, second]).status, 'exhausted', command)
  }
  for (const command of [
    'pnpm test 2>&1',
    'pnpm test &>test.log',
    'pytest -k "red & green"',
    "test -f 'a&b' && npm test",
  ])
    assert.equal(review([first, completed(1, [cmd(command)])]).status, 'review', command)
})

test('runner failure summaries veto a masked exit code, including after another passing check', () => {
  for (const output of [
    'test result: FAILED. 2 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out',
    '=== 2 passed, 1 failed in 0.11s ===',
    '=== 2 passed, 1 error in 0.04s ===',
    'Ran 3 tests in 0.01s\n\nFAILED (errors=1)',
    'Tests run: 3, Failures: 0, Errors: 1, Skipped: 0',
    'FAIL\texample.org/module\t0.302s',
    'Tests: 2 passed, 1 failed, 3 total',
    'Tests  2 passed | 1 failed (3)',
  ]) {
    const second = completed(1, [cmd('node --check src/index.js'), cmd('make test', output)])
    assert.equal(second.verification?.state, 'failed', output)
    assert.equal(review([first, second]).status, 'exhausted', output)
  }
  for (const output of [
    'test result: ok. 1 passed; 0 failed; 0 ignored',
    'Tests run: 3, Failures: 0, Errors: 0, Skipped: 0',
    'Tests: 3 passed, 3 total',
    'example: 1 failed attempt then retry',
  ]) {
    assert.equal(completed(1, [cmd('make test', output)]).verification?.state, 'checked', output)
  }
})

test('a failed suite stays open across cycles until the original Tester slot reruns it', () => {
  const command = 'pnpm test -- checkout'
  const failed = completed(1, [{ ...cmd(command, '1 failed'), exit_code: 1 }])
  const initial = review([first, failed], 3)
  assert.equal(initial.cycle, 2)
  assert.match(briefing({ ...initial, next: 'Builder' }), /Failed suite · "pnpm test -- checkout"/)
  const wrongSlot = completed(0, [cmd(command, '1 passed')], 2)
  const second = completed(1, [cmd('pnpm test -- shipping', '1 passed')], 2)
  const goal: Goal = JSON.parse(JSON.stringify(initial))
  goal.steps.push(wrongSlot, second, step(2, 2))
  goal.next = 'Reviewer'
  goal.slot = 2
  assert.ok(advance(goal, completed(2, [], 2)))
  assert.equal(goal.cycle, 3)
  assert.match(goal.note, /Passing rerun required · pnpm test -- checkout/)
  const final = structuredClone(goal)
  for (const check of [
    cmd(command, '0 passed'),
    cmd(command, '1 failed'),
    cmd('pnpm test -- checkout-lite', '1 passed'),
  ]) {
    const stale = structuredClone(goal)
    stale.next = 'Reviewer'
    stale.slot = 2
    stale.steps.push(
      completed(0, [cmd('pnpm test')], 3),
      completed(1, [check, cmd('git diff --check')], 3),
      step(2, 3),
    )
    assert.ok(advance(stale, completed(2, [], 3)))
    assert.equal(stale.status, 'exhausted')
  }
  final.next = 'Reviewer'
  final.slot = 2
  final.steps.push(
    completed(0, [cmd('pnpm test')], 3),
    completed(1, [cmd(command, '1 passed')], 3),
    step(2, 3),
  )
  assert.ok(advance(final, completed(2, [], 3)))
  assert.equal(final.status, 'review')
})

test('missing, contradictory and failing acceptance reports cannot be signed off with PASS', () => {
  const checks = ['Handle refunds', 'Cap the total']
  const verdict = (summary: string) => {
    const g = review([first, completed(1, [cmd('pnpm test')])])
    g.status = 'running'
    g.checks = checks
    const criteria = checks.map(() => ({ state: 'missing' as const }))
    g.steps[2] = { ...step(2), criteria }
    assert.ok(advance(g, { ...completed(2, []), criteria, summary: summary + '\nVERDICT: PASS' }))
    return g
  }
  const yes = 'CHECK 1 PASS Refund assertion passed'
  const all = yes + '\nCHECK 2 PASS Upper bound asserted'
  for (const report of [
    '',
    yes,
    yes + '\nCHECK 2 FAIL No limit',
    all + '\nCHECK 2 FAIL Stale',
    all + '\nCHECK 3 PASS Unknown',
    yes + '\nCHECK 2 PASS ',
  ]) {
    const g = verdict(report)
    assert.equal(g.status, 'exhausted')
    assert.match(g.note, /Criterion/)
  }
  assert.equal(verdict(all).status, 'review')
})

test('late diagnostics preserve bounded failure context for the correct Tester and Builder', () => {
  const failure = completed(1, [
    {
      ...cmd(
        'pnpm test -- limits',
        'negative total: -10 !== 0\n' + 'z'.repeat(3000) + '\n1 failed',
      ),
      exit_code: 1,
    },
    ...Array.from({ length: 6 }, () => cmd('git diff --check')),
  ])
  failure.agent = 'Taylor'
  const goal = review([first, failure], 3)
  assert.doesNotMatch(JSON.stringify(failure.evidence), /negative total/)
  const recheck = (slot: number) => briefing({ ...goal, next: 'Tester', slot })
  for (const text of [recheck(1), briefing({ ...goal, next: 'Builder' })]) {
    assert.match(text, /Failure output · SF-2 · Cycle 1 · "Taylor"/)
    assert.match(text, /negative total: -10 !== 0/)
    assert.doesNotMatch(text, /z{601}/)
  }
  assert.doesNotMatch(recheck(0), /Failure output · SF-2/)
})

test('a masked failure alongside a passing check blocks the Tester', () => {
  const second = completed(1, [
    cmd('node --test cart.mjs; echo done', 'ℹ fail 1\ndone'),
    cmd('git diff --check'),
  ])
  assert.equal(second.verification?.state, 'failed')
  assert.equal(review([first, second]).status, 'exhausted')
  assert.ok(!second.suites?.some((row) => row.command.includes(';')))
})

test('a Builder failure belongs to the first Tester slot and survives a different slot passing', () => {
  const pipeline = freezeTeam(standard, [])
  pipeline.steps.splice(3, 0, pipeline.steps[2])
  const g: Goal = {
    ...review([first, completed(1, [cmd('pnpm test')])]),
    status: 'running',
    pipeline,
    slot: 2,
    next: 'Tester',
    steps: [],
    cycle: 1,
  }
  function attempt(slot: number, items: object[]) {
    const s = step(slot)
    s.role = pipeline.steps[slot].role
    g.steps.push(s)
    results(
      {
        outcome: 'completed',
        events: [...items, { type: 'agent_message', text: 'Checked' }].map((item) =>
          JSON.stringify({ type: 'item.completed', item }),
        ),
      },
      s,
      g.repo,
      g,
    )
    return s
  }
  const command = 'pnpm test -- discount'
  attempt(1, [{ ...cmd(command, 'setup error'), exit_code: 1 }])
  assert.match(briefing(g), /Failed suite · "pnpm test -- discount"/)
  assert.doesNotMatch(briefing({ ...g, slot: 3 }), /Failed suite · "pnpm test -- discount"/)
  assert.equal(attempt(2, [cmd('git diff --check')]).verification?.state, 'incomplete')
  attempt(3, [cmd(command, '1 passed')])
  assert.equal(goalProgress(g).checked, 1)
  assert.match(briefing(g), /Failed suite · "pnpm test -- discount"/)
})

test('empty and all-skipped runs need a real replacement before a Tester slot counts', () => {
  for (const [command, output] of [
    ['node --test', 'ℹ tests 0\nℹ pass 0'],
    ['pnpm test', '2 tests skipped'],
    ['pytest -q', '=== 2 skipped, 1 deselected in 0.03s ==='],
    ['npx jest', 'Tests:       2 skipped, 2 total'],
    ['pnpm vitest', 'Tests  2 skipped (2)'],
    ['cargo test', 'test result: ok. 0 passed; 0 failed; 1 ignored'],
    ['go test ./...', '?    example.org/api   [no test files]'],
    ['python -m unittest', 'Ran 2 tests in 0.001s\n\nOK (skipped=2)'],
    ['mvn test', 'Tests run: 2, Failures: 0, Errors: 0, Skipped: 2'],
    ['node --test; echo done', '# tests 0\ndone'],
  ]) {
    const empty = cmd(command, output)
    const other = cmd('git diff --check')
    for (const events of [
      [other, empty],
      [empty, other],
      [empty, cmd('pnpm test')],
    ]) {
      const result = completed(1, events)
      assert.equal(result.verification?.state, 'missing', output)
      assert.equal(review([first, result], 2).cycle, 2, output)
    }
    const fixed = completed(1, [empty, cmd('node --test test/ledger.mjs', 'ℹ pass 1\nℹ fail 0')])
    assert.equal(review([first, fixed]).status, 'review', output)
  }
})

test('mixed suites still count when another target executed tests', () => {
  for (const out of [
    '=== 2 skipped, 1 passed in 0.15s ===',
    'Tests: 2 skipped, 1 passed, 3 total',
    'Tests  1 passed | 2 skipped (3)',
    'test result: ok. 0 passed; 0 failed; 0 ignored\ntest result: ok. 2 passed; 0 failed; 0 ignored',
    '?    example.org/api   [no test files]\nok   example.org/lib  0.001s',
    'Ran 2 tests in 0.001s\n\nOK (skipped=1)',
    'Tests run: 2, Failures: 0, Errors: 0, Skipped: 1',
  ])
    assert.equal(completed(1, [cmd('make test', out)]).verification?.state, 'checked', out)
})

test('a skipped retry cannot discharge an unnamed failed suite', () => {
  const failure = completed(1, [{ ...cmd('pytest -q', '1 failed'), exit_code: 1 }])
  const g = review([first, failure], 2)
  const retry = completed(
    1,
    [cmd('pytest -q', '1 skipped in 0.01s'), cmd('pnpm test', '1 passed')],
    2,
  )
  g.next = 'Reviewer'
  g.slot = 2
  g.steps.push(completed(0, [cmd('pnpm test')], 2), retry, step(2, 2))
  assert.ok(advance(g, completed(2, [], 2)))
  assert.equal(g.status, 'exhausted')
  assert.match(g.note, /Passing rerun required/)
})

test('a discovery gap survives checkpoint reload and follows only its own Tester slot', () => {
  const goal = review([first, completed(1, [cmd('pnpm test')])], 3)
  goal.steps = []
  function run(slot: number, cycle: number, command: string, output: string) {
    const s = step(slot, cycle)
    const events = [cmd(command, output), { type: 'agent_message', text: 'Reviewed.' }].map(
      (item) => JSON.stringify({ type: 'item.completed', item }),
    )
    results({ outcome: 'completed', events }, s, goal.repo, JSON.parse(JSON.stringify(goal)))
    goal.steps.push(s)
    return s
  }
  assert.equal(run(1, 1, 'pytest', '1 skipped').discovery?.state, 'empty')
  assert.equal(run(0, 2, 'git diff --check', '').verification?.state, 'checked')
  assert.equal(run(1, 2, 'git diff --check', '').verification?.state, 'missing')
  assert.equal(run(1, 3, 'pytest -k price', '2 passed').discovery?.state, 'restored')
  assert.equal(run(1, 4, 'node --check main.js', '').verification?.state, 'checked')
})

test('automatic Builder evidence must postdate the last edit, including an in-flight check', () => {
  const run = (events: object[]) => {
    const builder: Step = { ...step(1), role: 'Builder' }
    const goal = {
      ...review([]),
      write: true,
      proofPolicy: 'independent-v1' as const,
      steps: [builder],
    }
    results(
      { outcome: 'completed', events: events.map((e) => JSON.stringify(e)) },
      builder,
      'x',
      goal,
    )
    return builder.verification
  }
  const item = { ...cmd('node --test cart.test.js', '2 passed'), id: 'test' }
  const started = { type: 'item.started', item }
  const checked = { type: 'item.completed', item }
  const patch = {
    type: 'item.completed',
    item: { type: 'file_change', changes: [{ path: 'cart.ts' }] },
  }
  const write = {
    type: 'item.completed',
    item: cmd("cat > cart.ts <<'EOF'\nexport const x = 2\nEOF"),
  }
  for (const edit of [patch, write]) {
    for (const events of [
      [started, checked, edit],
      [started, edit, checked],
      [edit, started, checked, edit],
    ]) {
      const proof = run(events)
      assert.equal(proof?.state, 'missing')
      assert.match(proof!.reason, /latest edit/)
    }
    assert.equal(run([edit, started, checked])?.state, 'checked')
    assert.equal(
      run([edit, started, { type: 'item.completed', item: { ...item, exit_code: 1 } }])?.state,
      'failed',
    )
  }
})

test('a Builder retry must cover the missed test file from the prior assignment', () => {
  const g: Goal = { ...review([]), write: true, proofPolicy: 'independent-v1', steps: [] }
  const run = (items: object[]) => {
    const builder: Step = { ...step(1), job: 'run-' + g.steps.length, role: 'Builder' }
    g.steps.push(builder)
    results(
      {
        outcome: 'completed',
        events: items.map((item) => JSON.stringify({ type: 'item.completed', item })),
      },
      builder,
      'x',
      g,
      '/checkout',
    )
    return builder
  }
  const edit = {
    type: 'file_change',
    changes: [{ path: '/checkout/cart.test.mjs' }, { path: 'tests/refund.test.mjs' }],
  }
  const first = run([edit, cmd('node --test cart.test.mjs', '2 passed')])
  assert.equal(first.verification?.state, 'missing')
  assert.equal(first.unverifiedTests?.length, 1)
  first.proofRetry = 'retry'
  assert.equal(run([cmd('node --test cart.test.mjs', '2 passed')]).verification?.state, 'missing')
  assert.equal(
    run([cmd("node --test './tests/refund.test.mjs'", '3 passed')]).verification?.state,
    'checked',
  )
})

test('a login shell and a non-login shell can attest the same named Node regression only', () => {
  const file = 'queue.dedup.test.mjs'
  const suite = 'node --test ' + file
  const builder = {
    ...step(0),
    role: 'Builder' as const,
    job: 'build',
    outcome: 'completed',
    suites: [
      {
        command: "/bin/zsh -lc '" + suite + "'",
        state: 'failed' as const,
        cases: ['concurrent sends', 'reentry'],
      },
    ],
  }
  const pipeline = freezeTeam(standard, [])
  pipeline.steps = [pipeline.steps[1], pipeline.steps[2], pipeline.steps[3]]
  function replay(command: string, output = '✔ concurrent sends\n✔ reentry\nℹ pass 2') {
    const tester = { ...step(1), summary: 'Reran both cases' }
    const goal = { cycle: 1, steps: [builder, tester], pipeline } as Goal
    results(
      {
        outcome: 'completed',
        events: [JSON.stringify({ type: 'item.completed', item: cmd(command, output) })],
      },
      tester,
      undefined,
      goal,
    )
    return tester
  }
  const run = "/bin/zsh -c '" + suite + "'"
  assert.equal(replay(run).verification?.state, 'checked')
  assert.deepEqual(replay(run).suites?.[0].cases, ['concurrent sends', 'reentry'])
  assert.equal(
    replay(run, '✔ concurrent sends\n✔ reentry # SKIP\nℹ pass 1').verification?.state,
    'incomplete',
  )
  for (const other of [
    'cd src && ' + suite,
    'ENV=other ' + suite,
    suite + ' && true',
    suite + ' --test-name-pattern=one',
    'node --test other.test.mjs',
  ]) {
    assert.notEqual(replay("/bin/zsh -c '" + other + "'").verification?.state, 'checked')
  }
})

test('independent verification briefs use read-only probe guidance', () => {
  const goal = review([first])
  for (const next of ['Tester', 'Reviewer'] as const) {
    const prompt = briefing({
      ...goal,
      steps: [],
      status: 'running',
      next,
      slot: next === 'Tester' ? 0 : 2,
      proofPolicy: 'independent-v1',
    })
    assert.match(prompt, /Avoid shell heredocs/)
    assert.match(prompt, /sandbox denial separately/)
  }
})

test('a denied inline probe gets one independent read-only retry, never a pass or another Builder', () => {
  const deny = {
    ...cmd(
      "/bin/zsh -lc \"node --input-type=module <<'EOF'\nimport assert from 'node:assert/strict'\nassert.ok(true)\nEOF\"",
      'Command denied by sandbox',
    ),
    status: 'failed',
    exit_code: 1,
    id: 'denied',
  }
  const pending = step(0)
  const prior: Step = {
    ...step(0),
    job: 'prior',
    proofRetry: 'retry' as const,
    probeRecheck: true,
    outcome: 'completed',
  }
  const goal: Goal = {
    ...review([]),
    status: 'running',
    next: 'Tester',
    slot: 0,
    steps: [prior, pending],
    proofPolicy: 'independent-v1',
  }
  function run(items: object[]) {
    const s = step(0)
    results(
      {
        outcome: 'completed',
        events: items.map((item) => JSON.stringify({ type: 'item.completed', item })),
      },
      s,
      goal.repo,
      goal,
    )
    return s
  }
  for (const bad of [
    [deny, deny],
    [deny, { ...deny, command: 'node --test queue.mjs' }],
    [{ ...deny, status: 'completed' }],
    [{ ...deny, aggregated_output: 'AssertionError' }],
    [{ ...deny, command: 'node --test queue.mjs' }],
  ]) {
    assert.equal(run(bad).deniedProbe, undefined)
  }
  const denied = run([deny, cmd('node --test queue.mjs', '2 passed')])
  assert.equal(denied.verification?.state, 'failed')
  assert.equal(denied.deniedProbe, true)
  assert.ok(advance(goal, denied))
  assert.equal(goal.next, 'Tester')
  assert.equal(goal.steps.at(-1)?.proofRetry, 'retry')
  assert.match(briefing(goal), /sandbox denied/)
  const retry: Goal = JSON.parse(JSON.stringify(goal))
  retry.steps.push({ ...pending, job: 'fresh' })
  assert.ok(advance(retry, { ...denied, job: 'fresh' }))
  assert.equal(retry.status, 'blocked')
  assert.equal(retry.steps.at(-1)?.proofRetry, 'blocked')
})

test('verification continues through shrinking sets of missed tests and stops at a repeated gap', () => {
  const g: Goal = { ...review([]), proofPolicy: 'independent-v1', steps: [] }
  const files = ['price', 'coupon', 'tax', 'checkout'].map((name) => name + '.test.ts')
  for (const file of files) {
    const current: Step = {
      ...step(1),
      job: file,
      role: 'Builder',
      outcome: 'completed',
      verification: { state: 'missing', reason: 'uncovered' },
      unverifiedTests: files.slice(files.indexOf(file)),
    }
    g.steps.push(current)
    current.proofRetry = proofTransition(g, current)
    assert.equal(current.proofRetry, 'retry')
  }
  const last = { ...g.steps.at(-1)!, job: 'repeat' }
  g.steps.push(last)
  assert.equal(proofTransition(g, last), 'blocked')
})
