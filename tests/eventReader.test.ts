import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { followJournal } from '../src/tasks/followJournal.ts'
import { confirmLaunch, readJournal, transition } from '../src/tasks/eventReader.ts'
import type { Task } from '../src/tasks/types.ts'

const row = (e: object) => JSON.stringify(e) + '\n'
const delta = { seq: 0, type: 'agent_message.delta', item_id: 'm', delta: 'Check ' }
const complete = { type: 'end', outcome: 'completed', resumable: true }
const task: Task = {
  id: 55,
  title: 'Test',
  repo: 'example',
  branch: 'main',
  source: 'Codex',
  agent: 'Codex',
  seconds: 0,
  entries: [{ kind: 'user', text: 'go' }],
  base: 1,
  following: true,
  stage: 'Planning',
  job: 'original',
}
test('state machine rejects premature, stale and repeated transitions', () => {
  const connecting = { phase: 'connecting', failures: 0 } as const
  const end = { type: 'end', end: { type: 'end', outcome: 'completed', resumable: true } } as const
  assert.equal(transition(connecting, end), connecting)
  const waiting = transition(connecting, { type: 'disconnect' })
  assert.equal(transition(waiting, { type: 'opened' }), waiting)
  const done = transition(transition(connecting, { type: 'opened' }), end)
  assert.equal(done.phase, 'finished')
  assert.equal(transition(done, { type: 'disconnect' }), done)
  const canceled = transition(waiting, { type: 'cancel' })
  assert.equal(transition(canceled, { type: 'retry' }), canceled)
})
test('replayed deltas and truncated chunks preserve one AI SDK reply and its original prompt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frames = new Map<number, FrameRequestCallback>()
  Object.assign(globalThis, {
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      frames.set(1, cb)
      return 1
    },
    cancelAnimationFrame: () => frames.clear(),
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  const offsets: number[] = []
  const patches: Partial<Task>[] = []
  const cancel = followJournal(
    {
      ...task,
      entries: [...task.entries, { kind: 'status', text: 'Previous retry', reconnecting: true }],
    },
    (_, patch) => patches.push(patch),
    async (offset) => {
      offsets.push(offset)
      if (!offset) return new Response(row(delta) + '{"seq":1')
      return new Response(
        row(delta) +
          row({
            seq: 1,
            type: 'item.completed',
            item: { type: 'agent_message', text: 'Check passed', id: 'm' },
          }) +
          row({ type: 'turn.completed', seq: 2 }) +
          row(complete),
      )
    },
  )
  t.after(cancel)
  await settle()
  frames.get(1)!(0)
  assert.match(patches.at(-1)!.entries!.at(-1)!.text, /Reconnecting/)
  assert.equal(patches.at(-1)!.entries!.at(-1)!.reconnecting, true)
  assert.equal(patches.at(-1)!.entries!.filter((entry) => entry.reconnecting).length, 1)
  assert.equal(
    patches.some((p) => p.stage === 'Review'),
    false,
  )
  t.mock.timers.tick(1000)
  await settle()
  assert.deepEqual(offsets, [0, 1])
  const final = patches.at(-1)!
  assert.equal(
    final.entries!.some((entry) => entry.reconnecting),
    false,
  )
  assert.deepEqual(
    final.entries!.map((e) => e.text),
    ['go', 'Check passed'],
  )
  assert.equal(final.outcome, 'completed')
  assert.equal(final.following, false)
})
test('malformed, skipped, incomplete and unavailable reads never imply review or advance the cursor', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const replies = [
    '{bad}\n',
    row({ ...delta, seq: 2 }),
    row(complete),
    row({ seq: 0, type: 'plan', steps: [null] }),
    row({ seq: 0, type: 'oops' }),
    row({ ...delta, delta: 4 }),
    '',
  ]
  const seen: number[] = []
  const statuses: string[] = []
  const finish: string[] = []
  const cancel = readJournal(
    async (offset) => {
      seen.push(offset)
      const body = replies.shift()
      return body === undefined
        ? new Response(
            row({ type: 'error', message: 'Runner restarted' }) +
              row({ ...complete, outcome: 'interrupted' }),
          )
        : new Response(body, { status: body ? 200 : 503 })
    },
    {
      write() {},
      status: (text) => statuses.push(text),
      finish: (end) => finish.push(end.outcome),
    },
  )
  t.after(cancel)
  for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
    await settle()
    assert.deepEqual(finish, [])
    t.mock.timers.tick(seconds * 1000)
  }
  await settle()
  assert.deepEqual(finish, ['interrupted'])
  assert.equal(statuses.length, 7)
  assert.deepEqual(seen, Array(8).fill(0))
})
test('idle stream is canceled, then retries from the committed cursor without starting a turn', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen: number[] = []
  const signals: AbortSignal[] = []
  const cancel = readJournal(
    async (offset, signal) => {
      seen.push(offset)
      signals.push(signal)
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(row(delta)))
          },
        }),
      )
    },
    {
      write() {},
      status() {},
      finish() {
        assert.fail()
      },
    },
    5000,
  )
  await settle()
  t.mock.timers.tick(5000)
  await settle()
  assert.equal(signals[0].aborted, true)
  t.mock.timers.tick(1000)
  await settle()
  assert.deepEqual(seen, [0, 1])
  cancel()
  await settle()
  t.mock.timers.tick(90000)
  await settle()
  assert.equal(signals[1].aborted, true)
  assert.equal(seen.length, 2)
})
test('replacing a watcher discards late responses and stale cleanup cannot abort its successor', async (t) => {
  let resolve!: (value: Response) => void
  const old = new Promise<Response>((done) => {
    resolve = done
  })
  const updates: Partial<Task>[] = []
  const first = followJournal(
    task,
    (_, patch) => updates.push(patch),
    () => old,
  )
  const second = followJournal(
    { ...task, job: 'next' },
    (_, patch) => updates.push(patch),
    async () => new Response(row({ type: 'turn.completed', seq: 0 }) + row(complete)),
  )
  t.after(second)
  first()
  resolve(new Response(row(delta)))
  await settle()
  assert.equal(updates.length, 1)
  assert.equal(updates[0].outcome, 'completed')
  assert.deepEqual(updates[0].entries, task.entries)
})
test('a terminal journal record alone cannot complete a job and a replay cannot duplicate command output', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen: number[] = []
  const values: Partial<Task>[] = []
  const item = { id: 'cmd', type: 'command_execution', command: 'pnpm test' }
  const command =
    row({ type: 'item.started', seq: 0, item }) +
    row({ type: 'command.delta', seq: 1, item_id: 'cmd', delta: 'passed' })
  const terminal =
    row({ type: 'item.completed', seq: 2, item: { ...item, exit_code: 0 } }) +
    row({ type: 'turn.completed', seq: 3 })
  const frames = new Map<number, FrameRequestCallback>()
  Object.assign(globalThis, {
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      frames.set(1, cb)
      return 1
    },
    cancelAnimationFrame: () => frames.clear(),
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  const cancel = followJournal(
    task,
    (_, p) => values.push(p),
    async (offset) => {
      seen.push(offset)
      if (!offset) return new Response(command)
      return new Response(offset === 2 ? command + terminal : row(complete))
    },
  )
  t.after(cancel)
  for (let i = 0; i < 2; i++) {
    await settle()
    frames.get(1)!(0)
    assert.equal(
      values.some((p) => p.following === false || p.stage === 'Review'),
      false,
    )
    t.mock.timers.tick(1000)
  }
  await settle()
  assert.deepEqual(seen, [0, 2, 4])
  const final = values.at(-1)!
  assert.equal(final.outcome, 'completed')
  assert.equal(final.entries?.length, 2)
  assert.equal(final.entries?.[1].detail, 'passed')
})
test('a lost launch acknowledgement probes the original journal and never launches twice', async () => {
  let launches = 0
  const start = async () => {
    launches++
    throw TypeError('disconnected')
  }
  const result = await confirmLaunch('original', start, async (id) => {
    assert.equal(id, 'original')
    return new Response('', { headers: { 'Content-Type': 'application/x-ndjson' } })
  })
  assert.deepEqual(result, { id: 'original' })
  assert.equal(launches, 1)
  await assert.rejects(
    confirmLaunch('uncertain', start, async () => new Response('missing', { status: 400 })),
    /Could not confirm Codex launch uncertain/,
  )
  assert.equal(launches, 2)
})

test('pause drains the current journal without creating a review or completed turn', async (t) => {
  Object.assign(globalThis, { requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  for (const pauseReason of ['manual', 'shutdown']) {
    const updates: Partial<Task>[] = []
    const cancel = followJournal(
      task,
      (_, patch) => updates.push(patch),
      async () =>
        new Response(
          row({ seq: 0, type: 'turn.started' }) +
            row({ seq: 1, type: 'error', message: 'Session paused.' }) +
            row({ type: 'end', outcome: 'paused', resumable: true, pauseReason }),
        ),
    )
    t.after(cancel)
    await settle()
    const patch = updates.at(-1)!
    assert.equal(patch.outcome, 'paused')
    assert.equal(patch.pauseReason, pauseReason)
    assert.equal(patch.following, false)
    assert.equal(patch.resumable, true)
    assert.notEqual(patch.stage, 'Review')
    assert.equal(patch.entries?.at(-1)?.text, 'Session paused.')
  }
})

test('a pause envelope cannot end an unterminated, invalid or nonresumable stream', async () => {
  for (const [terminal, receipt] of [
    [false, { pauseReason: 'manual' }],
    [true, { pauseReason: 'manual', resumable: false }],
    [true, { pauseReason: 'invalid' }],
  ] as const) {
    const messages: string[] = []
    const cancel = readJournal(
      async () =>
        new Response(
          (terminal ? row({ type: 'error', seq: 0, message: 'Session paused.' }) : '') +
            row({ type: 'end', outcome: 'paused', resumable: true, ...receipt }),
        ),
      {
        write() {},
        finish() {
          assert.fail('invalid pause accepted')
        },
        status(message) {
          messages.push(message)
        },
      },
    )
    await settle()
    cancel()
    assert.match(messages[0], /Invalid Codex completion/)
  }
})
