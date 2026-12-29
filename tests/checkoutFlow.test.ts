import test from 'node:test'
import assert from 'node:assert/strict'
import { checkoutFlow as step, type CheckoutFlow } from '../src/workspace/checkoutFlow.ts'
const root = {
  id: 'root',
  name: 'project',
  branch: 'main',
  path: '/project',
  head: 'a',
  main: true,
  root: true,
}
const list = { selected: root.id, choices: [root] }
const ready: CheckoutFlow = { phase: 'browse', list }
test('checkout refresh can be retried and ignores stale results after browsing', () => {
  const retry = step({ phase: 'loading' }, { type: 'failure', message: 'Unavailable' })
  assert.equal(retry.error, 'Unavailable')
  assert.deepEqual(step(step(retry, { type: 'refresh' }), { type: 'loaded', list }), ready)
  assert.equal(step(ready, { type: 'loaded', list: { ...list, choices: [] } }), ready)
  assert.equal(step(ready, { type: 'switch', target: 'missing' }), ready)
})
test('creating a worktree is single flight and failed switches retry only the switch', () => {
  const editing = step(ready, { type: 'branch' })
  const creating = step(editing, { type: 'create' })
  assert.equal(step(creating, { type: 'create' }), creating)
  assert.equal(step(creating, { type: 'cancel' }), creating)
  assert.equal(step(creating, { type: 'failure', message: 'Name in use' }).phase, 'branch')
  const updated = {
    selected: 'feature',
    choices: [root, { ...root, id: 'feature', name: 'feature' }],
  }
  const switching = step(creating, { type: 'created', list: updated })
  const failed = step(switching, { type: 'failure', message: 'Busy' })
  assert.equal(failed.list?.selected, 'root')
  assert.deepEqual(step(failed, { type: 'switch', target: 'feature' }), switching)
})
