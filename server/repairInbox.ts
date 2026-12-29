import { isDeepStrictEqual } from 'node:util'
import { branchDiscussion } from '../shared/branchDiscussion.ts'
import { repairInboxPage, type RepairCursor, type RepairInboxRow } from '../shared/repairInbox.ts'
import type { RepairReceipt } from '../shared/repairReceipt.ts'
import type { TeamPost } from '../shared/contracts.ts'
import { inspectRepair } from './repairProgress.ts'
import type { RepairOptions } from './repairs.ts'

export function channelFor(receipt: RepairReceipt, posts: TeamPost[]) {
  const topic = posts.find((p) => p.id === receipt.root)?.branch
  if (!topic || topic.head !== receipt.head) return
  const link = branchDiscussion(receipt.project, topic, posts)
  if (link.phase === 'linked' && link.root.id === receipt.root) return link.root.channel
}

// Use only this checkout's receipts. No cursor or client-supplied target
// grants access to another journal. A missing worktree affects one row.
export async function inspectPage(
  { scope, runtime, scopes, active, check }: Omit<RepairOptions, 'context'>,
  project: string,
  before?: RepairCursor,
) {
  const { storage } = runtime
  const page = storage.repairPage(project, before)
  const posts = storage.goalPosts()
  const rows: RepairInboxRow[] = []
  // Each inspection already runs two Git processes. Bound concurrent work
  // and retain the source journal's sort order for keyset pagination.
  for (let i = 0; i < page.rows.length; i += 2) {
    check()
    const pair = await Promise.all(
      page.rows.slice(i, i + 2).map(async (receipt): Promise<RepairInboxRow> => {
        const channel = channelFor(receipt, posts)
        if (receipt.phase !== 'ready') return { receipt, channel }
        const progress =
          channel && receipt.target !== scope
            ? await inspectRepair(receipt, scope, storage, scopes, active)
            : ({ phase: 'unavailable' } as const)
        return { receipt, channel, progress }
      }),
    )
    rows.push(...pair)
  }
  check()
  const latest = storage.goalPosts()
  if (
    !isDeepStrictEqual(page, storage.repairPage(project, before)) ||
    rows.some((row) => row.channel !== channelFor(row.receipt, latest))
  )
    throw Error('The list of fixes changed. Refresh and try again.')
  const last = rows.at(-1)?.receipt
  const next = page.more && last ? { updated: last.updated, id: last.id } : undefined
  return repairInboxPage.parse({ rows, next })
}
