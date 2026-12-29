import test from 'node:test'
import assert from 'node:assert/strict'
import { distinctCheckoutPath } from '../src/workspace/checkoutPath.ts'

const repo = (path: string) => ({
  id: path,
  name: 'ledger',
  main: true,
  root: false,
  path,
})

test('duplicate repository names reveal the shortest distinguishing folder suffix', () => {
  const one = repo('/private/clients/alpha/apps/ledger')
  const two = repo('/private/clients/beta/apps/ledger')
  const three = repo('/private/other/ledger')
  const choices = [one, two, three]
  assert.equal(distinctCheckoutPath(one, [one]), undefined)
  assert.equal(distinctCheckoutPath(one, choices), '…/alpha/apps/ledger')
  assert.equal(distinctCheckoutPath(two, choices), '…/beta/apps/ledger')
  assert.equal(distinctCheckoutPath(three, choices), '…/other/ledger')
})

test('paths that are suffixes of other checkouts stay distinct', () => {
  const root = repo('/apps/ledger')
  const nested = repo('/archive/apps/ledger')
  assert.equal(distinctCheckoutPath(root, [root, nested]), '/apps/ledger')
  assert.equal(distinctCheckoutPath(nested, [root, nested]), '…/archive/apps/ledger')
  const win = repo('C:\\work\\ledger')
  assert.equal(distinctCheckoutPath(win, [win, repo('D:\\work\\ledger')]), win.path)
})
