import assert from 'node:assert/strict'
import test from 'node:test'
import { canOpen, fixList, initialList, type FixListState } from '../src/team/fixList.ts'
import type { RepairCursor, RepairInboxRow } from '../shared/repairInbox.ts'
import type { RepairProgress } from '../shared/repairProgress.ts'

const project = 'local/site'
function row(n: number, updated = 100, phase: RepairProgress['phase'] = 'working'): RepairInboxRow {
  return {
    receipt: {
      id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
      project,
      updated,
      root: 'branch-' + 'a'.repeat(32),
      branch: 'fix/login-' + n,
      head: 'b'.repeat(40),
      digest: 'c'.repeat(64),
      title: 'Login ' + n,
      phase: 'ready',
      target: 'd'.repeat(24),
    },
    channel: 'review',
    progress: { phase },
  }
}

function full(start: number) {
  const rows = Array.from({ length: 12 }, (_, i) => row(start - i, 100, 'approved'))
  const { updated, id } = rows[11].receipt
  return { rows, next: { updated, id } }
}

function harness() {
  const states: FixListState[] = []
  const requests: {
    before?: RepairCursor
    signal: AbortSignal
    resolve: (value: unknown) => void
    reject: (error: Error) => void
  }[] = []
  const list = fixList(
    project,
    (before, signal) =>
      new Promise<unknown>((resolve, reject) => requests.push({ before, signal, resolve, reject })),
    (state) => states.push(state),
  )
  return { ...list, requests, states, latest: () => states.at(-1) ?? initialList }
}

async function expanded() {
  const list = harness()
  const first = list.read('start')
  list.requests[0].resolve(full(24))
  await first
  const second = list.read('more')
  assert.deepEqual(list.requests[1].before, full(24).next)
  list.requests[1].resolve({ rows: [row(12)] })
  await second
  assert.equal(list.latest().pages, 2)
  return list
}

test('poll rebuilds the loaded depth atomically from new cursors and stops early on shrink', async () => {
  const { read, latest, states, requests } = await expanded()
  await read('more')
  assert.equal(requests.length, 2)
  const old = latest()
  const polling = read('poll')
  assert.equal(requests[2].before, undefined)
  requests[2].resolve(full(25))
  await Promise.resolve()
  assert.deepEqual(requests[3].before, full(25).next)
  assert.equal(requests[3].signal, requests[2].signal)
  assert.deepEqual(latest(), { ...old, phase: 'refreshing' })
  for (const action of ['start', 'refresh', 'more', 'poll'] as const) await read(action)
  assert.equal(requests.length, 4)
  requests[3].resolve(full(13))
  await polling
  assert.deepEqual(latest(), {
    phase: 'ready',
    pages: 2,
    rows: [...full(25).rows, ...full(13).rows],
    next: full(13).next,
  })
  assert.deepEqual(
    states.map((s) => s.phase),
    ['loading', 'ready', 'loadingMore', 'ready', 'refreshing', 'ready'],
  )
  const refresh = read('refresh')
  requests[4].resolve({ rows: [] })
  await refresh
  assert.equal(requests.length, 5)
  assert.equal(latest().pages, 1)
  assert.deepEqual(latest().rows, [])
  assert.equal(latest().next, undefined)
})

const foreign = row(1)
foreign.receipt.project = 'other/site'
for (const [name, response] of Object.entries({
  malformed: { rows: [{ ...row(1), progress: undefined }] },
  foreign: { rows: [foreign] },
  duplicate: { rows: [row(24, 99)] },
  newer: { rows: [row(1, 101)] },
  'out of order tie': { rows: [row(25)] },
  'bad cursor': { ...full(12), next: full(24).next },
  'network error': new Error('offline'),
})) {
  test(
    name + ' on poll page two clears stale approvals and requires explicit recovery',
    async () => {
      const { read, latest, requests } = await expanded()
      const poll = read('poll')
      requests[2].resolve(full(24))
      await Promise.resolve()
      if (response instanceof Error) requests[3].reject(response)
      else requests[3].resolve(response)
      await poll
      assert.deepEqual(latest(), { ...initialList, phase: 'failed' })
      await read('poll')
      await read('more')
      assert.equal(requests.length, 4)
      const retry = read('refresh')
      assert.equal(requests[4].before, undefined)
      assert.equal(latest().phase, 'loading')
      requests[4].resolve(full(24))
      await retry
      assert.deepEqual(latest(), { ...full(24), phase: 'ready', pages: 1 })
    },
  )
}

for (const action of ['start', 'more', 'poll'] as const) {
  test('close during ' + action + ' aborts reads and ignores late completion', async () => {
    const list = action === 'poll' ? await expanded() : harness()
    if (action === 'more') {
      const start = list.read('start')
      list.requests[0].resolve(full(24))
      await start
    }
    const pending = list.read(action)
    if (action === 'poll') {
      list.requests[2].resolve(full(24))
      await Promise.resolve()
    }
    const request = list.requests.at(-1)!
    const rendered = list.states.length
    const count = list.requests.length
    list.close()
    assert.ok(request.signal.aborted)
    if (action === 'more') request.reject(new Error('cancelled'))
    else request.resolve({ rows: [row(1)] })
    await pending
    await list.read('refresh')
    assert.equal(list.states.length, rendered)
    assert.equal(list.requests.length, count)
  })
}

test('direct open requires an existing discussion and an accessible ready destination', () => {
  const item = row(1)
  assert.equal(canOpen({ ...item, channel: undefined }), false)
  assert.equal(canOpen({ ...item, progress: undefined }), false)
  const { id, project, root, branch, head, digest, title, updated } = item.receipt
  const base = { id, project, root, branch, head, digest, title, updated }
  for (const phase of ['creating', 'failed'] as const)
    assert.equal(canOpen({ channel: item.channel, receipt: { ...base, phase } }), false)
  assert.equal(
    canOpen({
      channel: item.channel,
      receipt: { ...base, phase: 'created', target: 'd'.repeat(24) },
    }),
    false,
  )
  for (const phase of ['discarded', 'unavailable'] as const)
    assert.equal(canOpen(row(1, 100, phase)), false)
  for (const phase of [
    'draft',
    'working',
    'ready',
    'approval',
    'paused',
    'pausing',
    'blocked',
    'recovering',
    'interrupted',
    'stopped',
    'exhausted',
    'review',
    'approved',
  ] as const)
    assert.equal(canOpen(row(1, 100, phase)), true, phase)
})

test('same receipt timestamp can carry new child progress and revoke direct opening', async () => {
  const { read, latest, requests } = harness()
  const start = read('start')
  requests[0].resolve({ rows: [row(1, 100, 'approved')] })
  await start
  assert.ok(canOpen(latest().rows[0]))
  const poll = read('poll')
  requests[1].resolve({ rows: [row(1, 100, 'unavailable')] })
  await poll
  assert.equal(latest().phase, 'ready')
  assert.equal(latest().rows[0].progress?.phase, 'unavailable')
  assert.equal(canOpen(latest().rows[0]), false)
})

type ReceiptPhase = RepairInboxRow['receipt']['phase']
function lifecycle(phase: ReceiptPhase, updated: number): RepairInboxRow {
  const item = row(1, updated)
  if (phase === 'ready') return item
  const { id, project, root, branch, head, digest, title } = item.receipt
  const base = { id, project, root, branch, head, digest, title, updated }
  return {
    channel: item.channel,
    receipt: phase === 'created' ? { ...base, phase, target: 'd'.repeat(24) } : { ...base, phase },
  }
}

async function checkPoll(
  previous: RepairInboxRow,
  next: RepairInboxRow,
  accepted: boolean,
  description: string,
) {
  const { read, latest, requests } = harness()
  const start = read('start')
  requests[0].resolve({ rows: [previous] })
  await start
  assert.equal(latest().phase, 'ready', description)
  const poll = read('poll')
  requests[1].resolve({ rows: [next] })
  await poll
  if (accepted) {
    assert.equal(latest().phase, 'ready', description)
    assert.deepEqual(latest().rows, [next], description)
  } else {
    assert.deepEqual(latest(), { ...initialList, phase: 'failed' }, description)
  }
}

const advances: Record<ReceiptPhase, ReceiptPhase[]> = {
  creating: ['created', 'ready', 'failed'],
  created: ['ready'],
  ready: [],
  failed: [],
}
const phases = Object.keys(advances) as ReceiptPhase[]
for (const from of phases) {
  test(
    'polling from ' + from + ' accepts only unchanged receipts or strictly newer legal transitions',
    async () => {
      for (const to of phases) {
        for (const updated of [99, 100, 101]) {
          const accepted =
            from === to ? updated === 100 : updated > 100 && advances[from].includes(to)
          await checkPoll(
            lifecycle(from, 100),
            lifecycle(to, updated),
            accepted,
            from + ' → ' + to + ' at ' + updated,
          )
        }
      }
    },
  )
}

test('a legal advance cannot change immutable request fields or redirect an existing target', async () => {
  for (const [field, value] of Object.entries({
    project: 'local/other',
    digest: 'e'.repeat(64),
    title: 'Changed',
    root: 'branch-' + 'f'.repeat(32),
    branch: 'fix/other',
    head: 'a'.repeat(40),
    target: 'a'.repeat(24),
  })) {
    const next = lifecycle('ready', 101)
    Object.assign(next.receipt, { [field]: value })
    await checkPoll(lifecycle('created', 100), next, false, field)
  }
})

test('poll checks previous IDs across page boundaries before publishing any rows', async () => {
  const { read, latest, requests } = await expanded()
  const poll = read('poll')
  requests[2].resolve(full(25))
  await Promise.resolve()
  requests[3].resolve({ rows: [row(13, 99)] })
  await poll
  assert.deepEqual(latest(), { ...initialList, phase: 'failed' })
})
