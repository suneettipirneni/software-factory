import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BackupReceipt, BackupStatus } from '../shared/backups.ts'
import { backupFlow } from '../src/workspace/backupFlow.ts'

const file = { id: 'new', path: '/new.sqlite', bytes: 50, created: 2 }
const older = { ...file, id: 'old', path: '/old.sqlite', created: 1, bytes: 30 }
const ready: Extract<BackupStatus, { phase: 'ready' }> = {
  phase: 'ready',
  availableBytes: 150,
  databaseBytes: 40,
  reserveBytes: 100,
  busy: false,
  backups: [file, older],
}
const receipt: BackupReceipt = {
  phase: 'created',
  file,
  jobs: 3,
  goals: 1,
  events: 40,
  interrupted: 2,
}

function setup() {
  const requests: unknown[] = []
  let inventory = ready
  const api: Parameters<typeof backupFlow>[0] = {
    list: async () => inventory,
    flush: async () => {},
    write: async (op) => {
      requests.push(op)
      const result = { ...file, id: op.requestId }
      if (op.action === 'create') {
        inventory = { ...inventory, backups: [result, ...inventory.backups] }
        return { ...receipt, file: result }
      }
      return { ...receipt, phase: 'recovered', file: { ...result, path: '/copy' } }
    },
  }
  return { ...backupFlow(api), api, requests }
}

test('save precedes backup, refresh selects the new file, duplicate submissions are ignored', async () => {
  const { send, snapshot, api, requests, subscribe } = setup()
  const states: string[] = []
  const stop = subscribe(() => states.push(snapshot().phase))
  let saved!: () => void
  api.flush = () =>
    new Promise<void>((resolve) => {
      saved = resolve
    })
  const loading = send({ type: 'refresh' })
  await send({ type: 'refresh' })
  await loading
  await send({ type: 'select', id: older.id })
  const writing = send({ type: 'create' })
  await send({ type: 'refresh' })
  await send({ type: 'create' })
  await send({ type: 'recover', id: older.id })
  assert.deepEqual(requests, [])
  saved()
  await writing
  stop()
  assert.deepEqual(states, ['loading', 'ready', 'ready', 'saving', 'writing', 'loading', 'ready'])
  assert.equal(requests.length, 1)
  const state = snapshot()
  assert.equal(state.phase, 'ready')
  assert.equal(state.selected?.id, state.receipt?.file.id)
  assert.equal(state.receipt?.phase, 'created')
})

test('save failure skips the copy and retry waits for a successful flush', async () => {
  const { send, snapshot, api, requests } = setup()
  api.flush = async () => {
    throw Error('Resolve unsaved changes.')
  }
  await send({ type: 'refresh' })
  await send({ type: 'create' })
  assert.equal(snapshot().phase, 'save-failed')
  assert.equal(requests.length, 0)
  api.flush = async () => {}
  await send({ type: 'retry' })
  assert.equal(requests.length, 1)
  assert.equal(snapshot().receipt?.phase, 'created')
})

test('recovery pins the selected backup and reuses the UUID after a lost receipt', async () => {
  const { send, snapshot, api, requests } = setup()
  let disconnect!: (reason: Error) => void
  const write = api.write
  api.write = (op) => {
    requests.push(op)
    return new Promise<BackupReceipt>((_, reject) => {
      disconnect = reject
    })
  }
  api.flush = async () => assert.fail('recovery must not touch the live journal')
  await send({ type: 'refresh' })
  await send({ type: 'select', id: older.id })
  await send({ type: 'select', id: 'removed' })
  await send({ type: 'recover', id: file.id })
  assert.equal(requests.length, 0)
  const running = send({ type: 'recover', id: older.id })
  assert.equal(snapshot().phase, 'writing')
  await send({ type: 'recover', id: older.id })
  await send({ type: 'dismiss' })
  disconnect(Error('Disconnected'))
  await running
  await send({ type: 'refresh' })
  await send({ type: 'select', id: file.id })
  await send({ type: 'create' })
  const state = snapshot()
  assert.equal(state.phase, 'uncertain')
  assert.equal(state.request.action, 'recover')
  assert.equal(state.request.id, older.id)
  assert.match(state.request.requestId, /^[a-f0-9-]{36}$/)
  api.write = write
  await send({ type: 'retry' })
  await send({ type: 'retry' })
  assert.deepEqual(requests, [state.request, state.request])
  const done = snapshot()
  assert.equal(done.phase, 'ready')
  assert.equal(done.selected, older)
  assert.equal(done.receipt?.file.path, '/copy')
})

test('memory, busy and insufficient capacity reject writes independently for each source', async () => {
  const { send, snapshot, api, requests } = setup()
  let inventory: BackupStatus = { phase: 'memory' }
  api.list = async () => inventory
  for (const status of [
    inventory,
    { ...ready, backups: [file], busy: true },
    { ...ready, backups: [file], availableBytes: 139 },
  ]) {
    inventory = status
    await send({ type: 'refresh' })
    await send({ type: 'create' })
    await send({ type: 'recover', id: file.id })
  }
  assert.equal(requests.length, 0)
  inventory = { ...ready, backups: [file, older], availableBytes: 130 }
  await send({ type: 'refresh' })
  await send({ type: 'select', id: older.id })
  await send({ type: 'recover', id: older.id })
  assert.equal(requests.length, 1)
  inventory = { ...ready, backups: [file], availableBytes: 140 }
  await send({ type: 'refresh' })
  await send({ type: 'recover', id: file.id })
  await send({ type: 'create' })
  assert.equal(requests.length, 2)
  assert.equal(snapshot().receipt?.phase, 'created')
})

test('a failed list refresh preserves the receipt and never repeats the write', async () => {
  const { send, snapshot, api, requests } = setup()
  const list = api.list
  await send({ type: 'refresh' })
  api.list = async () => {
    throw Error('Unavailable')
  }
  await send({ type: 'create' })
  assert.equal(snapshot().phase, 'load-failed')
  const created = snapshot().receipt
  assert.equal(created?.phase, 'created')
  await send({ type: 'retry' })
  api.list = list
  await send({ type: 'refresh' })
  assert.equal(snapshot().phase, 'ready')
  assert.equal(snapshot().receipt, created)
  assert.equal(requests.length, 1)
})

test('wrong receipt cannot masquerade as success and dismiss does not resubmit', async () => {
  const { send, snapshot, api } = setup()
  api.write = async () => receipt
  await send({ type: 'refresh' })
  await send({ type: 'recover', id: file.id })
  assert.equal(snapshot().phase, 'uncertain')
  await send({ type: 'dismiss' })
  assert.equal(snapshot().phase, 'ready')
  assert.equal(snapshot().receipt, undefined)
  await send({ type: 'create' })
  assert.equal(snapshot().phase, 'uncertain')
  assert.equal(snapshot().receipt, undefined)
})
