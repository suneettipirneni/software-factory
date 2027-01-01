import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { draftClient } from '../src/goals/draftClient.ts'

const list = { action: 'list' } as const

function gate() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}

for (const first of [0, 1]) {
  for (const timing of ['before write', 'final signal only', 'no signals']) {
    test(`desk ${first}: first save with ${timing}`, { timeout: 3000 }, async (t) => {
      const db = openStore(process.cwd(), ':memory:')
      t.after(() => db.close())
      const root = randomUUID()
      const id = randomUUID()
      const save = (title: string, revision?: string) => ({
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
      const blocked = gate()
      const desks = [0, 1].map((index) => {
        const client = draftClient(root, 'web', async (request) => {
          const pause = index === first && request.action === 'save'
          if (pause && timing === 'before write') await blocked.wait
          const rows = db.goalDrafts('web', request)
          if (pause && timing !== 'before write') await blocked.wait
          return rows
        })
        t.after(client.close)
        return client
      })
      const local = desks[first]
      const remote = desks[1 - first]
      const pending = local.goalDrafts(save('Inventory'))
      if (timing === 'before write') {
        assert.deepEqual(await local.goalDrafts(list), [])
        blocked.release()
        const confirmed = await pending
        assert.deepEqual(
          confirmed.map((row) => row.input.title),
          ['Inventory'],
        )
        assert.deepEqual(confirmed, await remote.goalDrafts(list))
        assert.deepEqual(await local.goalDrafts(save('Inventory')), confirmed)
        return
      }

      const [initial] = await remote.goalDrafts(list)
      // Direct SQLite writes simulate commits whose broadcasts were missed.
      const [middle] = db.goalDrafts('web', save('Counts', initial.revision))
      const final = save('Final', middle.revision)
      if (timing === 'final signal only') {
        const received = gate()
        local.watchDrafts(received.release)
        await remote.goalDrafts(final)
        await received.wait
      } else db.goalDrafts('web', final)
      blocked.release()
      await assert.rejects(pending, /changed in another window/)
      await assert.rejects(local.goalDrafts(save('Stale', initial.revision)), /changed/)
      const current = await local.goalDrafts(list)
      assert.deepEqual(
        current.map((row) => row.input.title),
        ['Final'],
      )
      assert.deepEqual(await local.goalDrafts(save('Final', current[0].revision)), current)
    })
  }
}
