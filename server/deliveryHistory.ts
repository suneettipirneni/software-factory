import { basename } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  deliveryCheck,
  deliveryPage,
  type DeliveryReceipt,
  type DeliveryHistoryRequest,
} from '../shared/deliveryReceipt.ts'
import type { RepairOptions } from './repairs.ts'

function visible({ expected: _, ...row }: DeliveryReceipt) {
  return row
}

// A reopened review and edits to the original repair must not erase the
// history. Reading this ledger never authorizes another staging operation.
export async function deliveryHistory(
  input: DeliveryHistoryRequest,
  { scope, runtime, scopes, check }: Pick<RepairOptions, 'scope' | 'runtime' | 'scopes' | 'check'>,
) {
  const { storage, cwd } = runtime
  const { goal, head } = input
  function verifyOwner() {
    check()
    const matching = storage.goals().filter((g) => g.id === goal)
    const row = matching[0]
    if (
      matching.length !== 1 ||
      row.repo !== 'local/' + basename(cwd) ||
      row.repair?.target !== scope ||
      row.repair.topic.head !== head
    )
      throw Error('Unknown repair.')
  }
  verifyOwner()
  if (input.action === 'list') {
    const rows = storage.deliveries(scope, goal).map(visible)
    return deliveryPage.parse({ source: scope, goal, head, rows })
  }
  const saved = storage.delivery(input.attempt)
  if (
    !saved ||
    saved.source !== scope ||
    saved.goal !== goal ||
    saved.head !== head ||
    saved.updated !== input.updated ||
    !('target' in saved)
  )
    throw Error('Missing or stale delivery.')
  const status = await scopes.inspectDelivery(saved, check)
  verifyOwner()
  if (!isDeepStrictEqual(storage.delivery(input.attempt), saved)) throw Error('Delivery changed.')
  return deliveryCheck.parse({ row: visible(saved), status })
}
