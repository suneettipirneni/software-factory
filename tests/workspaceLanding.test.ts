import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workspaceAddress } from '../shared/workspaceLanding.ts'
import { isWorkspaceDocument } from '../desktop/navigation.ts'

test('Team landing needs a pinned root and cannot override another destination', () => {
  const origin = 'http://127.0.0.1:1234'
  const root = 'root=' + 'a'.repeat(24)
  const checkout = root + '&workspace=' + 'b'.repeat(24)
  for (const fields of [root, checkout]) {
    const target = fields + '&team=1'
    assert.deepEqual(workspaceAddress(new URLSearchParams(target)), { phase: 'team' })
    assert.ok(isWorkspaceDocument(origin + '/#' + target, origin))
  }
  for (const fields of [
    'team=1',
    root + '&team=0',
    root + '&team=1&team=1',
    root + '&team=1&workspace=bad',
    checkout + '&team=1&tree=staged',
    checkout + '&team=1&repair=a860e357-1437-48aa-8aae-bbfe596ac310',
    root +
      '&team=1&discussion=branch-' +
      'b'.repeat(32) +
      '&fix=a860e357-1437-48aa-8aae-bbfe596ac310',
  ]) {
    assert.equal(workspaceAddress(new URLSearchParams(fields)), undefined)
    assert.equal(isWorkspaceDocument(origin + '/#' + fields, origin), false)
  }
})
