import test from 'node:test'
import assert from 'node:assert/strict'
import { codexStream } from '../src/transcript/stream.ts'
import { parseTranscript } from '../src/transcript/parse.ts'
import { patchTask } from '../src/tasks/taskCollection.ts'
import type { Entry, Task } from '../src/tasks/types.ts'

const active: Task = {
  id: 21,
  title: 'Check price',
  repo: 'cart',
  branch: 'main',
  source: 'Codex',
  agent: 'Codex',
  seconds: 0,
  stage: 'Building',
  access: 'workspace-write',
  job: 'current',
  following: true,
  entries: [],
}
const start = (sessionReview: string, cycle: number) => ({
  type: 'turn.started',
  sessionReview,
  cycle,
})
const pass = {
  type: 'turn.completed',
  sessionReview: 'passed',
  cycle: 2,
  sessionCompletion: 'checked',
}
const answer = (text: string) => ({
  type: 'item.completed',
  item: { type: 'agent_message', id: text, text },
})
const command = (id: string, exit_code: number) => ({
  type: 'item.completed',
  item: {
    id,
    type: 'command_execution',
    command: 'node --test cart.test.js',
    exit_code,
    status: exit_code ? 'failed' : 'completed',
  },
})
const complete = (entries: Entry[], task = active) =>
  patchTask(
    [task],
    21,
    { entries, following: false, stage: 'Review', outcome: 'completed' },
    'current',
    'checked',
  )[0]

test('a fresh review clears the previous failed probe without hiding its findings or bypassing a human decision', async () => {
  let entries: Entry[] = []
  const stream = codexStream((next) => {
    entries = next
  })
  for (const event of [
    start('reviewing', 1),
    command('reviewing-1:test', 1),
    answer('REVISE'),
    start('correcting', 2),
    answer('Fixed'),
    start('reviewing', 2),
    command('reviewing-2:test', 0),
    answer('PASS'),
    pass,
  ])
    stream.write(JSON.stringify(event))
  await stream.close()
  assert.deepEqual(
    entries.filter((e) => e.kind === 'status').map((e) => e.sessionReview),
    ['reviewing', 'correcting', 'reviewing', 'passed'],
  )
  assert.deepEqual(
    entries.filter((e) => e.kind === 'tool').map((e) => e.toolState),
    ['output-error', 'output-available'],
  )
  assert.equal(complete(entries).stage, 'Done')
  assert.equal(complete(entries.slice(0, -1)).stage, 'Review')
  assert.equal(complete(entries.slice(-2)).stage, 'Review')
  assert.equal(
    complete(entries, { ...active, acceptance: [{ text: 'Sign off', done: false }] }).stage,
    'Review',
  )
  assert.equal(
    complete(entries, { ...active, plan: [{ step: 'Inspect receipt', status: 'pending' }] }).stage,
    'Review',
  )
  const failed = entries.slice()
  failed[failed.length - 3] = { ...failed[failed.length - 3], toolState: 'output-error' }
  assert.equal(complete(failed).stage, 'Review')
})

test('review-only recovery exposes no prompt and stale success cannot replace a stopped journal', () => {
  const event = {
    type: 'error',
    message: 'Operator stopped.',
    cycle: 1,
    sessionReview: 'stopped',
    reviewRetry: { prompt: 'private context', cycle: 1 },
  }
  const { entries } = parseTranscript(JSON.stringify(event))
  assert.equal(entries[0].reviewRetry, true)
  assert.match(entries[0].text, /Review stopped/)
  assert.doesNotMatch(JSON.stringify(entries), /private context/)
  const stopped = patchTask(
    [active],
    21,
    { entries, following: false, outcome: 'stopped', stage: 'Review' },
    'current',
  )
  assert.equal(
    patchTask(stopped, 21, { entries: [], outcome: 'completed' }, 'current', 'checked'),
    stopped,
  )
  const blocked = parseTranscript(
    JSON.stringify({
      type: 'turn.completed',
      sessionReview: 'blocked',
      message: 'Missing checkout.',
      verification: 'unconfirmed',
    }),
  )
  assert.match(blocked.entries[0].text, /Missing checkout/)
  assert.ok(blocked.entries[0].verificationGap)
  assert.equal(blocked.entries[0].reviewRetry, undefined)
})

test('review lesson protocol stays out of streaming and replay while ordinary messages remain intact', async () => {
  for (const suffix of ['none', '{"scope":"global","check":"verify a boundary"}']) {
    const body = 'Verdict: PASS\nExpected one, observed one.'
    const text = body + '\nLesson: ' + suffix
    const item = { type: 'agent_message', id: 'review', text }
    const final = { type: 'item.completed', sessionReview: 'reviewing', item }
    const seen: string[] = []
    const stream = codexStream((entries) => seen.push(entries.at(-1)?.text ?? ''))
    for (const delta of [body, '\nL', 'ess', 'on: ', suffix])
      stream.write(
        JSON.stringify({
          type: 'agent_message.delta',
          sessionReview: 'reviewing',
          item_id: item.id,
          delta,
        }),
      )
    stream.write(JSON.stringify(final))
    await stream.close()
    assert.ok(seen.includes(body))
    assert.ok(seen.every((s) => !s.includes('\nL')))
    assert.equal(parseTranscript(JSON.stringify(final)).entries[0].text, body)
    assert.equal(
      parseTranscript(JSON.stringify({ ...final, sessionReview: 'correcting' })).entries[0].text,
      text,
    )
  }
})
