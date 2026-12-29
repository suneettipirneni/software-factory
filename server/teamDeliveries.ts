import { basename } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  shareDelivery,
  teamDeliveryPage,
  teamDeliveryCheck,
  type TeamDeliveryRequest,
} from '../shared/teamDeliveries.ts'
import { approvedDeliveries } from '../shared/repairProgress.ts'
import { readLinkedRepair } from './repairProgress.ts'
import type { RepairOptions } from './repairs.ts'

const stale = 'The branch discussion or its approval changed. Refresh the fix.'

// A Team request is a read through the original repair receipt. Never open
// the repair or delivery runtime to discover, recover or verify worktrees.
export async function teamDeliveries(
  input: TeamDeliveryRequest,
  { scope, runtime, scopes, check, active }: Omit<RepairOptions, 'context'>,
) {
  const { project, id, root, revision, head, target } = input
  const pin = { project, id, root, revision, head, target }
  const storage = runtime.storage
  if (project !== 'local/' + basename(runtime.cwd) || scope === target) throw Error(stale)
  async function bind() {
    check()
    const receipt = storage.repair(id)
    if (
      receipt?.phase !== 'ready' ||
      receipt.project !== project ||
      receipt.root !== root ||
      receipt.head !== head ||
      receipt.target !== target
    )
      throw Error(stale)
    const checkpoint = await readLinkedRepair(receipt, scope, storage, scopes, active)
    return () => {
      const { repo, topic, journal } = checkpoint()
      check()
      const rows = approvedDeliveries(receipt, repo, topic, journal).slice(0, 50)
      if (!rows.length || rows.some((row) => row.revision !== revision)) throw Error(stale)
      return rows
    }
  }
  let approved = await bind()
  const rows = approved()
  if (input.action === 'list') return teamDeliveryPage.parse({ pin, rows: rows.map(shareDelivery) })
  const { attempt, updated } = input
  const saved = rows.find((row) => row.attempt === attempt)
  if (!saved || !('target' in saved) || saved.updated !== updated) throw Error(stale)
  function confirm() {
    const latest = approved().find((row) => row.attempt === attempt)
    if (!isDeepStrictEqual(saved, latest)) throw Error(stale)
  }
  const status = await scopes.inspectDelivery(saved, check, async () => {
    approved = await bind()
    confirm()
  })
  // No more Git awaits after the destination check. Refuse an approval
  // revoked while the index or the worktree was being inspected.
  confirm()
  return teamDeliveryCheck.parse({ pin, row: shareDelivery(saved), status })
}
