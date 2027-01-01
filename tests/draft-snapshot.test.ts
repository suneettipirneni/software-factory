import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { draftClient } from '../src/goals/draftClient.ts'

const list = { action: 'list' } as const

for (const first of [0, 1]) {
  for (const disconnect of [false, true]) {
    test(`desk ${first}: removal before save receipt, disconnect=${disconnect}`, async (t) => {
      const db = openStore(process.cwd(), ':memory:')
      t.after(() => db.close())
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const id = randomUUID()
      let offline = false
      // Separate channels suppress broadcasts while sharing the same SQLite store.
      const desks = [0, 1].map((index) => {
        const client = draftClient(randomUUID(), 'web', async (request) => {
          if (offline) throw Error('Offline')
          const rows = db.goalDrafts('web', request)
          if (index === first && request.action === 'save' && request.id === id) await held
          return rows
        })
        t.after(client.close)
        return client
      })
      const local = desks[first]
      const remote = desks[1 - first]
      const input = {
        repo: 'web',
        title: 'Inventory',
        instructions: 'Check the checkout',
        checks: ['Review the tests'],
        budget: 2,
        write: false,
      }
      const pending = local.goalDrafts({ action: 'save', id, input })
      const [saved] = await remote.goalDrafts(list)
      assert.equal(saved.input.title, 'Inventory')
      await remote.goalDrafts({ action: 'discard', id, revision: saved.revision })
      assert.deepEqual(await local.goalDrafts(list), [])
      offline = disconnect
      release()
      await assert.rejects(pending, /changed in another window/)
      offline = false
      await assert.rejects(local.goalDrafts({ action: 'save', id, input }), /changed/)
      assert.deepEqual(await remote.goalDrafts(list), [])
      await local.goalDrafts({ action: 'save', id: randomUUID(), input })
      assert.deepEqual((await remote.goalDrafts(list)).map((row) => row.input.title), ['Inventory'])
    })
  }
}

test('saving another brief clears a stale confirmation and keeps disjoint edits', async (t) => {
  const db = openStore(process.cwd(), ':memory:')
  t.after(() => db.close())
  const confirmed = new Set<string>()
  const desk = (dismiss?: (id: string) => void) =>
    draftClient(randomUUID(), 'web', async (request) => db.goalDrafts('web', request), dismiss)
  const local = desk((id) => confirmed.delete(id))
  const remote = desk()
  t.after(local.close)
  t.after(remote.close)
  const save = (id: string, title: string, revision?: string) => ({
    action: 'save' as const,
    id,
    revision,
    input: { repo: 'web', title, instructions: '', checks: [], budget: null, write: false },
  })
  const [a] = await local.goalDrafts(save(randomUUID(), 'Inventory'))
  confirmed.add(a.id)
  const shipping = randomUUID()
  await local.goalDrafts(save(shipping, 'Shipping'))
  confirmed.add(shipping)
  await remote.goalDrafts({ action: 'discard', id: a.id, revision: a.revision })
  const rows = await local.goalDrafts(save(randomUUID(), 'Orders'))
  assert.deepEqual(rows.map((row) => row.input.title).sort(), ['Orders', 'Shipping'])
  assert.deepEqual([...confirmed], [shipping])
  const b = rows.find((row) => row.id === shipping)!
  const c = rows.find((row) => row.id !== shipping)!
  await Promise.all([
    remote.goalDrafts(save(b.id, 'Sent', b.revision)),
    local.goalDrafts(save(c.id, 'Packed', c.revision)),
  ])
  await assert.rejects(local.goalDrafts(save(b.id, 'Stale', b.revision)), /changed/)
  for (const client of [remote, local]) {
    const titles = (await client.goalDrafts(list)).map((row) => row.input.title)
    assert.deepEqual(titles.sort(), ['Packed', 'Sent'])
  }
})
