import assert from 'node:assert/strict'
import test from 'node:test'
import { workCoach, workInstructions } from '../server/codex/initiative.ts'
import { hasOperatorBlock, workspaceReminder } from '../shared/sessionPrompt.ts'

const edit = { id: 'patch', type: 'file_change', status: 'completed' }
const command = (id: string, raw = 'node --test ledger.test.mjs') => ({
  id,
  type: 'command_execution',
  command: raw,
  status: 'completed',
  exit_code: 0,
  aggregated_output: '✔ checkout',
})
function check(c: ReturnType<typeof workCoach>, item: ReturnType<typeof command>) {
  c.observe('started', item)
  c.observe('completed', item)
}
test('an edit invalidates earlier probes, read commands and stale parallel completions', () => {
  const c = workCoach('workspace-write')
  const stale = command('early')
  c.observe('started', stale)
  c.observe('completed', edit)
  c.observe('completed', stale)
  check(c, command('read', 'cat ledger.mjs'))
  assert.match(c.advice('handoff'), /latest edit/)
  assert.equal(c.advice('blocker'), '')
  check(c, command('check'))
  assert.equal(c.advice('handoff'), '')
})

test('a suite needs the same command, named passes and a fresh start after a failure', () => {
  const c = workCoach('workspace-write')
  const concurrent = command('concurrent')
  c.observe('started', concurrent)
  check(c, { ...command('one'), exit_code: 1, aggregated_output: '✖ checkout\n1 failed' })
  c.observe('completed', concurrent)
  check(c, command('other', 'node --test other.mjs'))
  assert.match(c.advice('finding'), /isolate and fix/)
  check(c, { ...command('two'), aggregated_output: '✖ checkout\n# fail 1' })
  assert.match(c.advice('handoff'), /Change the hypothesis/)
  check(c, { ...command('skip'), aggregated_output: '✔ checkout # SKIP' })
  assert.match(c.advice('handoff'), /failed/)
  check(c, command('verified'))
  assert.equal(c.advice('handoff'), '')
})

test('read-only tasks get diagnostic advice without command output or write instructions', () => {
  const c = workCoach('read-only')
  check(c, { ...command('empty'), aggregated_output: 'private: value\nNo tests found' })
  assert.match(c.advice('handoff'), /Stay read-only/)
  assert.doesNotMatch(c.advice('finding'), /private|fix the cause/)
  assert.equal(c.advice('progress'), '')
  const prompt = workInstructions('read-only', false, false)
  assert.match(prompt, /Never edit files/)
  assert.match(prompt, /no live operator/)
  assert.doesNotMatch(prompt, /factory_report_friction/)
  assert.match(workInstructions('workspace-write', true, true), /factory_report_friction/)
})

test('local Team policy preserves exact operator block checks for old and new admissions', () => {
  const legacy =
    '\n\nStay within the selected workspace. Do not publish, push, merge, or send messages. End with checks performed, changes and any open questions for review.'
  const start = 'Work as Builder\n\nTask\nFix ledger\n\nCheck cents'
  for (const trailer of [legacy, workspaceReminder]) {
    assert.equal(hasOperatorBlock(start + trailer, 'Check cents'), true)
    assert.equal(hasOperatorBlock(start + trailer + 'extra', 'Check cents'), false)
    assert.equal(hasOperatorBlock(start + trailer, 'Other'), false)
  }
  assert.match(workspaceReminder, /send external messages/)
})

test('masked failures need a fresh standalone suite even across edits', () => {
  const c = workCoach('workspace-write')
  const stale = command('parallel')
  c.observe('started', stale)
  check(c, {
    ...command('masked', 'node --test ledger.test.mjs; echo done'),
    aggregated_output: '# fail 1\ndone',
  })
  c.observe('completed', stale)
  assert.match(c.advice('finding'), /compound command/)
  c.observe('completed', edit)
  check(c, command('type', 'pnpm typecheck'))
  check(c, command('maskedPass', 'node --test ledger.test.mjs; echo done'))
  assert.match(c.advice('handoff'), /standalone/)
  check(c, command('verified'))
  assert.equal(c.advice('handoff'), '')
})

test('a fresh passing summary replaces an empty selection, without erasing named failures', () => {
  const c = workCoach('read-only')
  const earlier = command('earlier')
  c.observe('started', earlier)
  const skipped = {
    ...command('empty', 'pytest -k ledger'),
    aggregated_output: '2 skipped in 0.2s',
  }
  check(c, skipped)
  c.observe('completed', { ...earlier, aggregated_output: '1 passed' })
  check(c, command('diff', 'git diff --check'))
  assert.match(c.advice('handoff'), /selection/)
  check(c, { ...command('failed'), exit_code: 1, aggregated_output: '✖ checkout\n1 failed' })
  check(c, { ...command('fixedSelection', 'pytest -k checkout'), aggregated_output: '2 passed' })
  assert.match(c.advice('handoff'), /failed/)
  check(c, { ...command('fixed'), aggregated_output: '✔ checkout\nℹ pass 1' })
  assert.equal(c.advice('handoff'), '')
})

test('a text search or constant assertion cannot verify a change', () => {
  const c = workCoach('workspace-write')
  c.observe('completed', edit)
  for (const raw of [
    'rg total',
    'git diff --check',
    'node --check cart.js',
    'python -c "assert 2==2"',
    'node -e "assert.strictEqual(42,42)"',
  ]) {
    check(c, command(raw, raw))
    assert.match(c.advice('handoff'), /latest edit/, raw)
  }
  check(c, command('real', 'python -c "from cart import total; assert total(2,3)==5"'))
  assert.equal(c.advice('handoff'), '')
})

test('verification follows new evidence, ignores stale starts and never revives a cancelled run', async () => {
  const { passTransition, permitsVerification } =
    await import('../server/codex/verificationPass.ts')
  const done = { type: 'complete' as const, turn: 'one', gap: true, permitted: true }
  const queued = passTransition({ phase: 'working' }, done)
  assert.equal(queued.phase, 'requested')
  assert.equal(passTransition(queued, done), queued)
  assert.equal(passTransition(queued, { type: 'started', turn: 'one' }), queued)
  const running = passTransition(queued, { type: 'started', turn: 'two' })
  assert.equal(running.phase, 'verifying')
  assert.equal(passTransition(running, done), running)
  assert.equal(passTransition(running, { ...done, turn: 'two' }).phase, 'finished')
  const follow = passTransition(running, { ...done, turn: 'two', progress: true })
  assert.equal(follow.phase, 'requested')
  const again = passTransition(follow, { type: 'started', turn: 'three' })
  assert.equal(passTransition(again, { ...done, turn: 'three', progress: false }).phase, 'finished')
  for (const current of [queued, running, follow, again]) {
    const stopped = passTransition(current, { type: 'stop' })
    assert.equal(passTransition(stopped, done), stopped)
  }
  for (const request of [
    'Do not run tests',
    'Skip verification',
    'Edit only',
    'no follow-up',
    'single turn',
  ])
    assert.equal(permitsVerification(request), false)
  assert.ok(permitsVerification('Fix the checkout regression.' + workspaceReminder))
})

test('a failed behavioral assertion survives unrelated passes until a fresh successful rerun', () => {
  const c = workCoach('workspace-write')
  const probe = 'python -c "from cart import total; assert total(2,3)==5"'
  c.observe('completed', edit)
  check(c, command('suite'))
  const earlier = command('parallel', probe)
  c.observe('started', earlier)
  check(c, { ...command('assert', probe), exit_code: 1, aggregated_output: 'AssertionError' })
  c.observe('completed', earlier)
  check(c, command('other'))
  assert.equal(c.needsVerification(), true)
  c.observe('completed', edit)
  check(c, command('retry', probe))
  assert.equal(c.needsVerification(), false)
})

test('verification checkpoints retain open steps across interruptions without copying journal text', async () => {
  const { verificationHistory } = await import('../server/codex/initiative.ts')
  const thread = 'checkout-thread'
  const events = [
    { type: 'thread.started', thread_id: thread },
    { type: 'plan', steps: [{ step: 'private plan', status: 'inProgress' }] },
    { type: 'item.completed', item: edit },
    {
      type: 'item.completed',
      item: { ...command('bad'), exit_code: 1, aggregated_output: '✖ private failure\n1 failed' },
    },
    { type: 'item.started', item: command('old') },
  ].map((e) => JSON.stringify(e))
  assert.throws(() => verificationHistory('workspace-write', 'other', events), /journal/)
  const state = verificationHistory('workspace-write', thread, events)
  assert.ok(state)
  assert.doesNotMatch(JSON.stringify(state), /private|node --test|ledger/)
  const resumed = workCoach('workspace-write', state)
  assert.equal(resumed.editedThisTurn(), false)
  const rerun = { ...command('old'), aggregated_output: '✔ private failure\n1 passed' }
  resumed.observe('completed', rerun)
  assert.equal(resumed.gap(), 'failed')
  check(resumed, rerun)
  assert.equal(resumed.gap(), 'plan')
  resumed.plan([{ status: 'completed' }])
  assert.equal(resumed.checkpoint(), undefined)
  resumed.observe('completed', edit)
  assert.equal(resumed.editedThisTurn(), true)
  assert.equal(resumed.gap(), 'unchecked')
})
test('checkpoint overflow never allows a partial rerun to clear the remaining failures', () => {
  const coach = workCoach('workspace-write')
  coach.observe('completed', edit)
  for (let i = 0; i < 33; i++)
    check(coach, { ...command('bad' + i, 'node --test ' + i + '.js'), exit_code: 1 })
  const state = coach.checkpoint()
  assert.equal(state?.failures.length, 32)
  assert.equal(state?.overflow, true)
  const resumed = workCoach('workspace-write', state)
  for (let i = 0; i < 33; i++) check(resumed, command('good' + i, 'node --test ' + i + '.js'))
  assert.equal(resumed.gap(), 'overflow')
})

test('a targeted run cannot stand in for another edited regression file', () => {
  const c = workCoach('workspace-write')
  c.observe('completed', {
    ...edit,
    changes: [{ path: 'price/cart.test.js' }, { path: 'tax/cart.test.js' }],
  })
  const run = (id: string, path: string) =>
    check(c, { ...command(id, 'node --test ' + path), aggregated_output: '2 passed' })
  run('price', 'price/cart.test.js')
  assert.equal(c.gap(), 'selection')
  run('tax', 'tax/cart.test.js')
  assert.equal(c.gap(), undefined)
})

test('test selections survive resume and ignore stale, filtered, empty and unrelated runs', () => {
  const c = workCoach('workspace-write')
  const stale = command('old', 'node --test')
  c.observe('started', stale)
  c.observe('completed', {
    ...edit,
    changes: [
      { path: 'a.test.mjs' },
      { path: 'test_total.py' },
      { path: 'b.test.mjs', kind: 'delete' },
    ],
  })
  c.observe('completed', stale)
  check(c, command('skip', 'node --test --test-name-pattern=total a.test.mjs'))
  check(c, command('other', 'pytest test_other.py'))
  assert.equal(c.gap(), 'selection')
  assert.equal(c.checkpoint()?.selection?.length, 2)
  check(c, command('full', "/bin/zsh -lc 'node --test'"))
  const saved = c.checkpoint()
  assert.equal(saved?.selection?.length, 1)
  assert.doesNotMatch(JSON.stringify(saved), /test_total/)
  const resumed = workCoach('workspace-write', saved)
  check(resumed, { ...command('empty', 'pytest test_total.py'), aggregated_output: '1 skipped' })
  assert.equal(resumed.gap(), 'empty')
  check(resumed, { ...command('ok', 'pytest test_total.py'), aggregated_output: '1 passed' })
  assert.equal(resumed.gap(), undefined)
})

test('session filing requires a clean read or checked edits and respects unresolved work', () => {
  const read = workCoach('read-only')
  assert.equal(read.completion(), 'answered')
  read.plan([{ status: 'pending' }])
  assert.equal(read.completion(), undefined)
  read.plan([{ status: 'completed' }])
  check(read, { ...command('red'), exit_code: 1 })
  assert.equal(read.completion(), undefined)
  const write = workCoach('workspace-write')
  check(write, command('before'))
  assert.equal(write.completion(), undefined)
  write.observe('completed', edit)
  assert.equal(write.completion(), undefined)
  check(write, command('after'))
  assert.equal(write.completion(), 'checked')
  write.observe('completed', edit)
  assert.equal(write.completion(), undefined)
})
