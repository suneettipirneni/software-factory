import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { deliveryRequest } from '../shared/repairDelivery.ts'
import {
  deliveryTransition as step,
  confirmDelivery,
  confirmDestination,
} from '../src/transcript/repairDeliveryFlow.ts'
const source = '0'.repeat(24)
const pin = { id: randomUUID(), revision: 'a'.repeat(64), head: 'b'.repeat(40) }
const checkout = {
  id: '1'.repeat(24),
  path: '/tmp/local',
  name: 'local',
  branch: 'deliver/fix',
  head: pin.head,
  main: false,
  root: false,
} as const
const download = { ...pin, action: 'download' } as const
const stage = { ...pin, action: 'stage', attempt: randomUUID(), branch: checkout.branch } as const
const patch = () => 'reviewed\n'
const result = { phase: 'staged' } as const

test('only the current operation can finish, with explicit retry or dismissal', () => {
  const idle = { phase: 'idle' } as const
  const verifying = step(idle, { type: 'submit' })
  const staging = step(idle, { type: 'submit', branch: checkout.branch })
  const created = { type: 'created', checkout, result } as const
  for (const state of [verifying, staging]) {
    for (const type of ['submit', 'dismiss', 'open'] as const)
      assert.equal(step(state, { type }), state)
  }
  assert.equal(step(verifying, created), verifying)
  assert.equal(step(staging, { type: 'downloaded' }), staging)
  assert.equal(step(staging, { ...created, checkout: { ...checkout, branch: 'other' } }), staging)
  const failed = step(staging, { type: 'failed', message: 'changed' })
  assert.equal(step(failed, created), failed)
  const retry = step(failed, { type: 'submit' })
  assert.deepEqual(retry, verifying)
  const done = step(retry, { type: 'downloaded' })
  assert.equal(done.phase, 'downloaded')
  assert.equal(step(done, { type: 'submit' }), done)
  assert.deepEqual(step(done, { type: 'dismiss' }), idle)
})

test('an incomplete worktree is retained through failed navigation, never staged twice', () => {
  const busy = step({ phase: 'idle' }, { type: 'submit', branch: checkout.branch })
  const incomplete = { phase: 'incomplete', message: 'Inspect' } as const
  const receipt = step(busy, { type: 'created', checkout, result: incomplete })
  const opening = step(receipt, { type: 'open' })
  assert.equal(opening.phase, 'opening')
  assert.equal(step(opening, { type: 'dismiss' }), opening)
  const retained = step(opening, { type: 'failed', message: 'Unavailable' })
  assert.deepEqual(retained, {
    phase: 'created',
    checkout,
    result: incomplete,
    error: 'Unavailable',
  })
  assert.equal(step(retained, { type: 'submit' }), retained)
  assert.deepEqual(step(step(retained, { type: 'dismiss' }), { type: 'open' }), { phase: 'idle' })
})

test('only an exact patch or pinned new worktree can be presented as delivered', () => {
  const file = { ...download, patch: patch() }
  const dest = { ...pin, action: 'stage', attempt: stage.attempt, checkout, result }
  assert.deepEqual(confirmDelivery(download, file, source, patch), file)
  assert.deepEqual(confirmDelivery(stage, dest, source, patch), dest)
  assert.throws(() => confirmDelivery(stage, { ...dest, attempt: randomUUID() }, source, patch))
  for (const fields of [
    { id: randomUUID() },
    { head: 'c'.repeat(40) },
    { revision: 'f'.repeat(64) },
    { patch: 'reviewed' },
    { patch: '' },
    { extra: true },
  ]) {
    assert.throws(() => confirmDelivery(download, { ...file, ...fields }, source, patch))
  }
  assert.throws(() => confirmDelivery(download, dest, source, patch))
  assert.throws(() => confirmDelivery(stage, file, source, patch))
  for (const fields of [
    { branch: 'other' },
    { head: 'c'.repeat(40) },
    { id: source },
    { main: true },
    { locked: true },
    { root: true },
  ])
    assert.throws(() =>
      confirmDelivery(stage, { ...dest, checkout: { ...checkout, ...fields } }, source, patch),
    )
  for (const input of [
    file,
    { ...download, branch: 'x' },
    { ...stage, branch: '../bad' },
    { ...stage, branch: 'HEAD' },
    { ...stage, branch: 'fix/.git' },
  ])
    assert.equal(deliveryRequest.safeParse(input).success, false)
})

test('opening a destination requires the same source and unique live branch, path and commit', () => {
  const list = { selected: source, choices: [checkout] }
  confirmDestination(list, source, checkout)
  for (const choices of [
    [],
    [checkout, checkout],
    ...[
      { id: source },
      { path: '/moved' },
      { branch: 'other' },
      { head: undefined },
      { locked: true },
    ].map((f) => [{ ...checkout, ...f }]),
  ])
    assert.throws(() => confirmDestination({ ...list, choices }, source, checkout))
  assert.throws(() => confirmDestination({ ...list, selected: checkout.id }, source, checkout))
})
