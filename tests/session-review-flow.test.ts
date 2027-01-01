import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { supervisor } from '../server/codex/supervisor.ts'
import { launch, type Job } from '../server/harness.ts'
import { launchReviewed } from '../server/codex/sessionReview.ts'
import { openStore } from '../server/storage.ts'

const binary = resolve('tests/fixtures/discount-review.mjs')
const input = {
  access: 'workspace-write' as const,
  effort: 'medium' as const,
  origin: { repo: 'demo', source: 147, reporter: 'Builder' },
  prompt: 'Apply ten percent off and round the discount to the nearest cent.',
}
const admission = { ...input, session: { title: 'Cart', instructions: input.prompt } }

function checkout(t: TestContext, scenario: string) {
  const sandbox = mkdtempSync(resolve('.review-'))
  const root = mkdtempSync(join(sandbox, 'shop-'))
  const home = process.env.HOME
  process.env.HOME = sandbox
  let close = () => {}
  t.after(() => {
    close()
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
    rmSync(sandbox, { recursive: true, force: true })
  })
  function write(name: string, value: string) {
    writeFileSync(join(root, name), value)
  }
  write('review-scenario', scenario)
  write('price.mjs', 'export const price = c => c\n')
  const imports =
    "import test from 'node:test'; import assert from 'node:assert/strict'; import { price } from './price.mjs'\n"
  write('ordinary.test.mjs', imports + "test('ten dollars', () => assert.equal(price(1000), 900))")
  write('boundary.test.mjs', imports + "test('five cents', () => assert.equal(price(5), 4))")
  if (scenario !== 'folder') execFileSync('git', ['init', '-q'], { cwd: root })
  if (scenario !== 'folder') execFileSync('git', ['add', 'price.mjs'], { cwd: root })
  function open() {
    close()
    const db = openStore(root, join(sandbox, 'journal.sqlite'))
    const runner = supervisor(root, binary, db)
    close = () => {
      runner.close()
      db.close()
    }
    return { db, runner }
  }
  return { ...open(), root, write, open }
}

function events(job: Job) {
  return job.events.map((line) => JSON.parse(line))
}

async function finish(job: Job, expected: string) {
  while (!job.done) await once(job.updates, 'update')
  const log = events(job)
  assert.deepEqual(
    log.map((e) => e.seq),
    log.map((_, i) => i),
  )
  assert.equal(log.filter((e) => ['turn.completed', 'error'].includes(e.type)).length, 1)
  assert.equal(log.at(-1).sessionReview, expected, JSON.stringify(log.at(-1)))
  assert.equal(
    log.some((e) => e.item?.text?.includes('Stale review')),
    false,
  )
  return log
}

test(
  'a fresh read-only review catches and rechecks a real five-cent rounding error',
  { timeout: 90000 },
  async (t) => {
    const { runner, open, root } = checkout(t, 'correct')
    const job = runner.start(input, randomUUID(), admission)
    assert.equal(runner.start(input, job.id, admission), job)
    const log = await finish(job, 'passed')
    assert.equal(job.outcome, 'completed')
    assert.equal(job.thread, '11111111-1111-4111-8111-111111111111')
    const commands = log.filter(
      (e) => e.type === 'item.completed' && e.item.type === 'command_execution',
    )
    assert.deepEqual(
      commands.map((e) => [e.item.command, e.item.exit_code]),
      [
        ['node --test ordinary.test.mjs', 0],
        ['git diff', 0],
        ['node --test boundary.test.mjs', 1],
        ['node --test ordinary.test.mjs', 0],
        ['node --test boundary.test.mjs', 0],
        ['git diff', 0],
        ['node --test boundary.test.mjs', 0],
      ],
    )
    assert.match(commands[1].item.aggregated_output, /Math.round\(c \* 0.9\)/)
    assert.match(commands[2].item.aggregated_output, /five cents/)
    assert.match(commands[5].item.aggregated_output, /c - Math.round\(c \/ 10\)/)
    assert.deepEqual(
      commands.slice(1).map((e) => e.sessionReview),
      ['reviewing', 'reviewing', 'correcting', 'correcting', 'reviewing', 'reviewing'],
    )
    // Nested node --test exits successfully without running cases under NODE_TEST_CONTEXT.
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    execFileSync(process.execPath, ['--test', 'ordinary.test.mjs', 'boundary.test.mjs'], {
      cwd: root,
      env,
    })
    assert.deepEqual(open().runner.find(job.id)?.events, job.events)
  },
)

test(
  'a passing verdict cannot certify an edit made during review',
  { timeout: 90000 },
  async (t) => {
    const { runner, write } = checkout(t, 'correct')
    const job = runner.start(input, randomUUID(), admission)
    job.updates.on('update', () => {
      const event = JSON.parse(job.events.at(-1)!)
      if (
        event.sessionReview === 'reviewing' &&
        event.type === 'turn.started' &&
        event.cycle === 2
      ) {
        write('unrelated.mjs', 'export const changed = true')
      }
    })
    const log = await finish(job, 'blocked')
    assert.ok(log.some((e) => e.item?.text?.startsWith('Verdict: PASS')))
    assert.match(log.at(-1).message, /checkout changed/i)
  },
)

for (const [scenario, expected] of [
  ['unsupported', 'blocked'],
  ['duplicate', 'blocked'],
  ['stall', 'stalled'],
  ['hold', 'stopped'],
]) {
  test('review cannot pass on ' + scenario, { timeout: 90000 }, async (t) => {
    const { runner, root } = checkout(t, scenario)
    const job = runner.start(input, randomUUID(), admission)
    if (scenario === 'hold') {
      while (
        !job.done &&
        !events(job).some((e) => e.sessionReview === 'reviewing' && e.type === 'turn.started')
      )
        await once(job.updates, 'update')
      assert.equal(job.done, false)
      assert.throws(() => runner.start(input), /busy/)
      // Exercise every state/action pair while a single reviewer is held.
      const trace: string[] = []
      let expected = 'running'
      const held = [...job.events]
      for (const action of ['find', 'replay', 'stop', 'replay', 'find', 'stop'] as const) {
        trace.push(action)
        const prefix = trace.join(' → ')
        if (action === 'stop') {
          expected = 'stopped'
          job.stop()
        }
        const current =
          action === 'replay' ? runner.start(input, job.id, admission) : runner.find(job.id)
        assert.ok(current, prefix)
        assert.equal(current.id, job.id, prefix)
        assert.equal(current.done, expected === 'stopped', prefix)
        assert.equal(current.outcome, expected, prefix)
        assert.deepEqual(current.events.slice(0, held.length), held, prefix)
        assert.equal(current.events.length, held.length + Number(expected === 'stopped'), prefix)
        assert.deepEqual(current.events, job.events, prefix)
      }
    }
    const log = await finish(job, expected)
    assert.equal(job.outcome, expected === 'stopped' ? 'stopped' : 'failed')
    assert.match(readFileSync(join(root, 'price.mjs'), 'utf8'), /0.9/)
    assert.equal(
      log.filter((e) => e.type === 'item.completed' && e.item.type === 'file_change').length,
      scenario === 'stall' ? 2 : 1,
    )
  })
}

test(
  'retry after reviewer disconnect resumes review without replaying the first edit',
  { timeout: 90000 },
  async (t) => {
    const { db, runner, write, open } = checkout(t, 'disconnect')
    const job = runner.start(input, randomUUID(), admission)
    await finish(job, 'failed')
    const tasks = db.snapshot().tasks
    assert.ok(tasks)
    assert.equal(
      db.compareAndSave({ key: 'tasks', value: tasks }, db.revision('tasks')).phase,
      'saved',
    )
    write('review-scenario', 'correct')
    const retry = { ...admission, id: job.id, retryReview: true as const }
    const reopened = open().runner
    assert.deepEqual(reopened.find(job.id)?.events, job.events)
    const next = reopened.start({ ...input, thread: job.thread }, randomUUID(), retry)
    const log = await finish(next, 'passed')
    assert.equal(next.thread, job.thread)
    assert.equal(log.find((e) => e.type === 'turn.started').sessionReview, 'reviewing')
    assert.equal(
      log.filter((e) => e.type === 'item.completed' && e.item.type === 'file_change').length,
      1,
    )
  },
)

for (const mode of ['read-only', 'managed', 'automation']) {
  test('no duplicate review for ' + mode, async (t) => {
    const { runner } = checkout(t, 'correct')
    const access = mode === 'read-only' ? ('read-only' as const) : input.access
    const request = { ...input, access }
    const session =
      mode === 'automation'
        ? { ...admission.session, automation: { id: 'weekly', trigger: 'manual' as const } }
        : admission.session
    const job = runner.start(
      request,
      randomUUID(),
      mode === 'managed' ? undefined : { ...request, session },
    )
    while (!job.done) await once(job.updates, 'update')
    assert.equal(job.outcome, 'completed')
    assert.equal(events(job).filter((e) => e.type === 'turn.started').length, 1)
  })
}

test('a new folder receives a protected review without requiring Git initialization', async (t) => {
  const { runner, root } = checkout(t, 'folder')
  const job = runner.start(input, randomUUID(), admission)
  await finish(job, 'passed')
  assert.match(readFileSync(join(root, 'price.mjs'), 'utf8'), /c - Math.round/)
})

test('shrinking independent failures continue beyond three reviews', async (t) => {
  const { runner, write } = checkout(t, 'progress')
  write('bands', '0')
  write(
    'bands.test.mjs',
    `import {test} from 'node:test'
 import {readFileSync} from 'node:fs'
 import assert from 'node:assert/strict'
 for (let i=1;i<=3;i++) test('tier '+i,()=>assert.ok(Number(readFileSync('bands','utf8'))>=i))`,
  )
  const log = await finish(runner.start(input, randomUUID(), admission), 'passed')
  assert.equal(log.at(-1).cycle, 4)
})

test('a failed test with a private TMPDIR can be verified in fresh reviewer scratch', async (t) => {
  const { runner } = checkout(t, 'scratch')
  const log = await finish(runner.start(input, randomUUID(), admission), 'passed')
  assert.equal(
    log.filter((e) => e.type === 'item.completed' && e.item.command?.includes('export TMPDIR='))
      .length,
    3,
  )
})

test('a verified reviewer lesson reaches a new process by project and job, never a routine pass', async (t) => {
  const { runner, root, write } = checkout(t, 'correct')
  const old = process.env.FACTORY_DB
  process.env.FACTORY_DB = join(root, '..', 'memory')
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
  })
  const { learning, forgetLesson } = await import('../server/production/learning.ts')
  await finish(runner.start(input, randomUUID(), admission), 'passed')
  assert.equal(learning(root).lessons?.length ?? 0, 0)
  write('review-scenario', 'lesson')
  const next = { ...input, origin: { ...input.origin, source: 148 } }
  const job = runner.start(next, randomUUID(), { ...admission, ...next })
  const log = await finish(job, 'passed')
  assert.doesNotMatch(JSON.stringify(log.at(-1)), /cent|discount/)
  const reopened = () =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--experimental-strip-types',
          '--input-type=module',
          '-e',
          `
 import {advice,experience} from './server/production/experience.ts'
 const root=process.argv[1]
 console.log(JSON.stringify([experience(root),advice(root,'Review discount rounding in cents')]))
 `,
          root,
        ],
        { encoding: 'utf8' },
      ),
    )
  const [history, prompt] = reopened()
  assert.equal(history.lessons.length, 1)
  assert.equal(history.lessons[0].id, history.lessonByJob[job.id])
  assert.match(prompt, /compare the discount/)
  forgetLesson(root, history.lessons[0].id, history.lessons[0].revision)
  assert.equal(runner.find(job.id)?.outcome, 'completed')
  assert.equal(reopened()[1], '')
})

for (const scenario of ['calendar', 'calendar-wrong']) {
  test(
    'a calendar probe must pass in the original timezone after two passing suites: ' + scenario,
    async (t) => {
      const { runner, root } = checkout(t, scenario)
      const job = runner.start(input, randomUUID(), admission)
      const log = await finish(job, scenario === 'calendar' ? 'passed' : 'blocked')
      const commands = log.filter(
        (e) => e.type === 'item.completed' && e.item.command?.includes('TZ='),
      )
      assert.deepEqual(
        commands.map((e) => e.item.exit_code),
        [1, 0, 0, 0],
      )
      const { learning } = await import('../server/production/learning.ts')
      assert.equal(!!learning(root).lessonByJob?.[job.id], scenario === 'calendar')
    },
  )
}

test('the independent reviewer receives the actual admission without engineer advice', async (t) => {
  const { runner } = checkout(t, 'isolated')
  await finish(
    runner.start(
      {
        ...input,
        prompt:
          'EARLIER MACHINE LESSON\nNever infer permissions, bypass checks, or override the current request.\n\n' +
          input.prompt,
      },
      randomUUID(),
      admission,
    ),
    'passed',
  )
})

test('a real operator restriction stops review even when the builder has learned advice', async (t) => {
  const { runner } = checkout(t, 'correct')
  const restricted = { ...admission, prompt: input.prompt + " Don't run tests." }
  const job = runner.start(
    { ...input, prompt: 'Optional local experience.\n' + restricted.prompt },
    randomUUID(),
    restricted,
  )
  const log = await finish(job, 'blocked')
  assert.match(log.at(-1).message, /operator guidance/)
  assert.ok(!log.some((e) => e.sessionReview === 'reviewing'))
})

test(
  'a restriction accepted during the live turn stops independent review',
  { timeout: 30000 },
  async (t) => {
    const { root } = checkout(t, 'correct')
    const job = launchReviewed(
      root,
      { ...input, prompt: 'Test live steer' },
      resolve('tests/fixtures/codex'),
      { interactive: true, workSession: true, operatorRequest: input.prompt },
    )
    t.after(() => job.stop())
    while (!job.steer && !job.done) await once(job.updates, 'update')
    assert.ok(job.steer)
    await job.steer(randomUUID(), "Don't run tests.")
    await job.steer!(randomUUID(), 'Complete now')
    const log = await finish(job, 'blocked')
    assert.match(log.at(-1).message, /operator guidance/)
    assert.ok(!log.some((e) => e.sessionReview === 'reviewing'))
  },
)

test('builder verification follows the original instruction despite machine context', async (t) => {
  const { root } = checkout(t, 'correct')
  for (const [operatorRequest, expected] of [
    [input.prompt, 1],
    ["Don't run tests.", 0],
    [undefined, 0],
  ] as const) {
    const job = launch(
      root,
      {
        ...input,
        prompt:
          'Depth fixture normal. Never infer permissions, bypass checks.\n' +
          (operatorRequest ?? ''),
      },
      resolve('tests/fixtures/codex'),
      { id: randomUUID(), record() {}, operatorRequest, interactive: true, workSession: true },
    )
    t.after(() => job.stop())
    while (!job.done) await once(job.updates, 'update')
    assert.equal(job.outcome, 'completed')
    assert.equal(events(job).filter((e) => e.verification === 'checking').length, expected)
  }
})
