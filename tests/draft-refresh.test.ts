import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { draftClient } from '../src/goals/draftClient.ts'
import { launchTransition as next } from '../src/goals/goalLaunch.ts'

for (const [intent, remoteFirst] of [
  ['save', false],
  ['start', false],
  ['save', true],
] as const) {
  test(`edit after interrupted refresh during ${intent}, remote first=${remoteFirst}`, async (t) => {
    const db = openStore(process.cwd(), ':memory:')
    t.after(() => db.close())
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
    const other = draftClient(randomUUID(), 'web', async (request) => db.goalDrafts('web', request))
    t.after(other.close)
    const revision =
      intent === 'save' ? (await other.goalDrafts(save('Original')))[0].revision : undefined
    let interrupt = true
    const editor = draftClient(randomUUID(), 'web', async (request) => {
      if (request.action === 'list' && interrupt) {
        interrupt = false
        throw Error('Offline')
      }
      return db.goalDrafts('web', request)
    })
    t.after(editor.close)

    const saving = next({ phase: 'editing', revision }, { type: 'save', intent })
    const failed = await editor.goalDrafts(save('Inventory', revision)).then(
      () => assert.fail('An interrupted refresh must leave the editor open'),
      (cause: Error) => next(saving, { type: 'failed', message: cause.message, cause }),
    )
    assert.equal(failed.phase, 'failed')
    const list = { action: 'list' } as const
    const [committed] = await other.goalDrafts(list)
    assert.equal(committed.input.title, 'Inventory')
    const retry = next(failed, { type: 'save', intent: 'save' })
    assert.equal(retry.phase, 'saving')
    if (remoteFirst) {
      await other.goalDrafts(save('Remote inventory', committed.revision))
      await assert.rejects(editor.goalDrafts(save('Revised inventory', retry.revision)), /changed/)
      const current = await editor.goalDrafts(list)
      assert.deepEqual(current.map((row) => row.input.title), ['Remote inventory'])
      return
    }
    const rows = await editor.goalDrafts(save('Revised inventory', retry.revision))
    assert.deepEqual(rows.map((row) => row.input.title), ['Revised inventory'])
    assert.equal(rows[0].id, id)
    await assert.rejects(other.goalDrafts(save('Stale', committed.revision)), /changed/)
    assert.deepEqual(await other.goalDrafts(list), rows)
  })
}
