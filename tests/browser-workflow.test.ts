import assert from 'node:assert/strict'
import test from 'node:test'
import type { Preview } from '../shared/browser.ts'
import { previewQueue, type PreviewWorkflow } from '../src/workspace/previewInputs.ts'

const target = { id: 'page', controlId: 'operator' }
const frame: Preview = {
  ...target,
  image: '',
  title: 'fixture',
  width: 390,
  height: 844,
  url: 'http://localhost:3000/',
  controlled: false,
  events: [],
}
const handoff = { action: 'handoff', ...target } as const

test('input failure drops a queued handoff and survives an outage until explicit retry', async () => {
  const changes: PreviewWorkflow[] = []
  const calls: string[] = []
  let offline = true
  const queue = previewQueue(
    async (command) => {
      calls.push(command.action)
      if (command.action === 'input') throw Error('Rejected input')
      if (command.action === 'status' && offline) throw Error('Offline')
      return frame
    },
    (state) => changes.push(state),
    () => {},
  )
  const input = queue.send({
    action: 'input',
    ...target,
    operations: [{ action: 'press', text: 'Enter' }],
  })
  const ask = queue.send(handoff)
  assert.equal(queue.send({ action: 'status' }), undefined)
  assert.equal(queue.send({ action: 'resize', mobile: true, ...target }), undefined)
  assert.deepEqual(await Promise.all([input, ask]), [null, null])
  assert.deepEqual(calls, ['input'])
  const failure = { phase: 'failed', action: 'input', error: 'Rejected input' }
  assert.deepEqual(changes.at(-1), failure)
  for (const disconnected of [true, true, false, false]) {
    offline = disconnected
    assert.equal(await queue.send({ action: 'status' }), offline ? null : frame)
    assert.deepEqual(changes.at(-1), offline ? { ...failure, refreshFailure: 'Offline' } : failure)
  }
  assert.equal(await queue.send(handoff), frame)
  assert.deepEqual(changes.at(-1), { phase: 'idle' })
})

test('a cancelled poll cannot restore an old input failure or run queued work', async () => {
  const changes: PreviewWorkflow[] = []
  const calls: string[] = []
  let rejectPoll!: (error: Error) => void
  const queue = previewQueue(
    async (command) => {
      calls.push(command.action)
      if (command.action === 'input') throw Error('Rejected input')
      return new Promise<Preview>((_, reject) => {
        rejectPoll = reject
      })
    },
    (state) => changes.push(state),
    () => {},
  )
  await queue.send({
    action: 'input',
    ...target,
    operations: [{ action: 'press', text: 'Enter' }],
  })
  const poll = queue.send({ action: 'status' })
  await Promise.resolve()
  const ask = queue.send(handoff)
  queue.cancel()
  const count = changes.length
  rejectPoll(Error('Offline'))
  assert.deepEqual(await Promise.all([poll, ask]), [null, null])
  assert.deepEqual(calls, ['input', 'status'])
  assert.equal(changes.length, count)
})

test('handoff requires the control period displayed when Ask Codex was clicked', async () => {
  const changes: PreviewWorkflow[] = []
  const current = { ...frame, controlId: 'returned' }
  const queue = previewQueue(
    async () => current,
    (state) => changes.push(state),
    () => {},
  )
  assert.equal(await queue.send(handoff), null)
  assert.equal(changes.at(-1)?.phase, 'failed')
  assert.equal(await queue.send({ ...handoff, controlId: current.controlId }), current)
  assert.equal(changes.at(-1)?.phase, 'idle')
})

test('successful poll recovers from offline status and late responses cannot undo close', async () => {
  const changes: PreviewWorkflow[] = []
  const pages: (Preview | null)[] = []
  let fail = true
  let resolve!: (p: Preview) => void
  const delayed = new Promise<Preview>((done) => {
    resolve = done
  })
  const queue = previewQueue(
    async (command) => {
      if (fail) throw Error('Offline')
      if (command.action === 'reload') return delayed
      return command.action === 'close' ? null : frame
    },
    (state) => changes.push(state),
    (page) => pages.push(page),
  )
  await queue.send({ action: 'status' })
  assert.equal(changes.at(-1)?.phase, 'failed')
  fail = false
  await queue.send({ action: 'status' })
  assert.equal(changes.at(-1)?.phase, 'idle')
  const reload = queue.send({ action: 'reload', ...target })
  await Promise.resolve()
  const close = queue.send({ action: 'close', ...target })
  assert.equal(queue.send({ action: 'close', ...target }), undefined)
  await close
  resolve(frame)
  assert.equal(await reload, null)
  assert.deepEqual(pages, [frame, null])
  assert.equal(changes.at(-1)?.phase, 'idle')
})

test('a browser grant binds a launch to one preview and operator period', async () => {
  const { startRequest } = await import('../shared/contracts.ts')
  const launch = { prompt: 'Inspect this page', access: 'read-only', effort: 'medium' }
  const browser = { id: crypto.randomUUID(), controlId: crypto.randomUUID() }
  assert.equal(startRequest.safeParse(launch).success, true)
  for (const stale of [browser.id, { id: browser.id }, { ...browser, controlId: '' }])
    assert.equal(startRequest.safeParse({ ...launch, browser: stale }).success, false)
  assert.deepEqual(startRequest.parse({ ...launch, browser }).browser, browser)
})
