import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test, { type TestContext } from 'node:test'
import { openStore } from '../server/storage.ts'
import type { DraftRequest } from '../shared/goalDrafts.ts'
import { draftClient } from '../src/goals/draftClient.ts'

const save = (id: string, title: string, revision?: string) => ({
  action: 'save' as const,
  id,
  revision,
  input: {
    repo: 'web',
    title,
    instructions: 'Check the checkout',
    checks: ['Review the tests'],
    budget: 2,
    write: false,
  },
})
const list = { action: 'list' } as const

test('reconnect clears only the superseded save confirmation', async (t) => {
  const { send } = fixture(t)
  const dismissed: string[] = []
  const client = draftClient(
    randomUUID(),
    'web',
    async (action) => send(action),
    (id) => dismissed.push(id),
  )
  t.after(client.close)
  const [saved] = await client.goalDrafts(save(randomUUID(), 'Inventory'))
  await client.goalDrafts(save(randomUUID(), 'Shipping'))
  dismissed.length = 0
  send({ action: 'discard', id: saved.id, revision: saved.revision })
  const rows = await client.goalDrafts(list)
  assert.deepEqual(
    rows.map((row) => row.input.title),
    ['Shipping'],
  )
  assert.deepEqual(dismissed, [saved.id])
})

test('a delayed save cannot confirm after a remote discard', { timeout: 3000 }, async (t) => {
  const { desk, send } = fixture(t)
  const root = randomUUID()
  const held = gate()
  const release = gate()
  const observed = gate()
  const local = desk(root, 'web', async (action) => {
    if (action.action !== 'save') return
    held.resolve()
    await release.promise
  })
  const remote = desk(root, 'web')
  local.watchDrafts(observed.resolve)
  const pending = local.goalDrafts(save(randomUUID(), 'Inventory'))
  await held.promise
  const [saved] = send(list)
  await remote.goalDrafts({ action: 'discard', id: saved.id, revision: saved.revision })
  await observed.promise
  release.resolve()
  await assert.rejects(pending, /changed/)
  assert.deepEqual(await local.goalDrafts(list), [])
})

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>((ready) => {
    resolve = ready
  })
  return { resolve, promise }
}
function fixture(t: TestContext) {
  const db = openStore(process.cwd(), ':memory:')
  t.after(() => db.close())
  const send = (action: DraftRequest) => db.goalDrafts('web', action)
  function desk(root: string, workspace: string, delay?: (action: DraftRequest) => Promise<void>) {
    const client = draftClient(root, workspace, async (action) => {
      const rows = send(action)
      await delay?.(action)
      return rows
    })
    t.after(client.close)
    return client
  }
  return { send, desk }
}

for (const first of [0, 1]) {
  for (const remote of ['rename', 'remove', 'add']) {
    test(`desk ${first}: ${remote} during delayed discard`, { timeout: 3000 }, async (t) => {
      const { send, desk } = fixture(t)
      const [inventory] = send(save(randomUUID(), 'Inventory'))
      const id = randomUUID()
      const shipping = send(save(id, 'Shipping')).find((row) => row.id === id)!
      const held = gate()
      const release = gate()
      const observed = gate()
      const root = randomUUID()
      const desks = [0, 1].map((i) =>
        desk(root, 'web', async (action) => {
          if (i === first && action.action === 'discard') {
            held.resolve()
            await release.promise
          }
        }),
      )
      const local = desks[first]
      const other = desks[1 - first]
      local.watchDrafts(observed.resolve)
      const discard = { action: 'discard' as const, id: inventory.id, revision: inventory.revision }
      const pending = local.goalDrafts(discard)
      await held.promise
      await other.goalDrafts(
        remote === 'remove'
          ? { action: 'discard', id, revision: shipping.revision }
          : remote === 'add'
            ? save(randomUUID(), 'Packing')
            : save(id, 'Shipping revised', shipping.revision),
      )
      await observed.promise
      release.resolve()
      const rows = await pending
      const expected =
        remote === 'remove' ? [] : remote === 'add' ? ['Packing', 'Shipping'] : ['Shipping revised']
      assert.deepEqual(rows.map((row) => row.input.title).sort(), expected)
      assert.deepEqual(await local.goalDrafts(discard), rows)
      if (remote === 'rename') {
        await assert.rejects(local.goalDrafts(save(id, 'Old', shipping.revision)), /changed/)
        assert.deepEqual(await local.goalDrafts(list), rows)
        await local.goalDrafts(save(id, 'Sent', rows[0].revision))
        assert.deepEqual(
          (await other.goalDrafts(list)).map((row) => row.input.title),
          ['Sent'],
        )
      }
    })
  }
}

test(
  'a change during the post-discard read invalidates that snapshot too',
  { timeout: 3000 },
  async (t) => {
    const { send, desk } = fixture(t)
    const [inventory] = send(save(randomUUID(), 'Inventory'))
    const root = randomUUID()
    const held = gate()
    const release = gate()
    const observed = gate()
    const reader = desk(root, 'web', async (action) => {
      if (action.action !== 'list') return
      held.resolve()
      await release.promise
    })
    const writer = desk(root, 'web')
    reader.watchDrafts(observed.resolve)
    const pending = reader.goalDrafts({
      action: 'discard',
      id: inventory.id,
      revision: inventory.revision,
    })
    await held.promise
    await writer.goalDrafts(save(randomUUID(), 'Shipping'))
    await observed.promise
    release.resolve()
    assert.deepEqual(
      (await pending).map((row) => row.input.title),
      ['Shipping'],
    )
  },
)

test('an older list cannot supersede a later read even without a notification', async (t) => {
  const { send, desk } = fixture(t)
  const held = gate()
  const release = gate()
  let first = true
  const reader = desk(randomUUID(), 'web', async () => {
    if (!first) return
    first = false
    held.resolve()
    await release.promise
  })
  const pending = reader.goalDrafts(list)
  await held.promise
  const expected = send(save(randomUUID(), 'Shipping'))
  assert.deepEqual(await reader.goalDrafts(list), expected)
  release.resolve()
  assert.deepEqual(await pending, expected)
})

for (const dimension of ['root', 'workspace']) {
  test(`copied draft survives discard in another ${dimension}`, { timeout: 3000 }, async (t) => {
    const a = fixture(t)
    const b = fixture(t)
    const id = randomUUID()
    const [original] = a.send(save(id, 'Inventory'))
    const copy = b.send(save(id, 'Shipping'))
    const root = randomUUID()
    const writer = a.desk(root, 'web')
    const reader = b.desk(
      dimension === 'root' ? randomUUID() : root,
      dimension === 'root' ? 'web' : 'shop',
    )
    const witness = a.desk(root, 'web')
    const delivered = gate()
    witness.watchDrafts(delivered.resolve)
    await writer.goalDrafts({ action: 'discard', id, revision: original.revision })
    await delivered.promise
    assert.deepEqual(await reader.goalDrafts(list), copy)
  })
}
