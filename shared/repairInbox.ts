import { z } from 'zod'
import { validChannel } from './branchDiscussion.ts'
import { repairProgress, type RepairProgress } from './repairProgress.ts'
import { repairCursor, repairReceipt, type RepairReceipt } from './repairReceipt.ts'

export { repairCursor }
export type RepairCursor = z.infer<typeof repairCursor>

const row = z
  .strictObject({
    receipt: repairReceipt,
    channel: z.string().regex(validChannel).optional(),
    progress: repairProgress.optional(),
  })
  .refine(({ receipt, progress }) => (receipt.phase === 'ready') === (progress !== undefined), {
    message: 'Only a ready repair has a progress snapshot.',
    path: ['progress'],
  })
export type RepairInboxRow = z.infer<typeof row>

const pageSize = 12
export const repairInboxPage = z
  .strictObject({
    rows: z.array(row).max(pageSize),
    next: repairCursor.optional(),
  })
  .refine(({ rows, next }) => {
    const ids = new Set<string>()
    let last: RepairCursor | undefined
    for (const { receipt } of rows) {
      if (ids.has(receipt.id)) return false
      if (
        last &&
        (receipt.updated > last.updated ||
          (receipt.updated === last.updated && receipt.id >= last.id))
      )
        return false
      ids.add(receipt.id)
      last = receipt
    }
    return (
      !next || (rows.length === pageSize && last?.id === next.id && last.updated === next.updated)
    )
  }, 'Invalid repair order or continuation cursor.')
export type RepairInboxPage = z.infer<typeof repairInboxPage>

// Receipt creation and delivery have separate lifecycles. A ready receipt
// only means the handoff succeeded, so its child phase determines priority.
type Phase = Exclude<RepairReceipt['phase'], 'ready'> | RepairProgress['phase'] | 'orphaned'
type Group = 'Needs you' | 'Running' | 'Drafts' | 'History'
const priorities = {
  approval: ['Needs you', 0],
  review: ['Needs you', 1],
  blocked: ['Needs you', 2],
  paused: ['Needs you', 2],
  exhausted: ['Needs you', 2],
  interrupted: ['Needs you', 3],
  recovering: ['Needs you', 3],
  creating: ['Needs you', 3],
  created: ['Needs you', 3],
  unavailable: ['Needs you', 3],
  orphaned: ['Needs you', 3],
  draft: ['Drafts', 4],
  working: ['Running', 5],
  ready: ['Running', 5],
  pausing: ['Running', 5],
  approved: ['History', 6],
  discarded: ['History', 6],
  stopped: ['History', 6],
  failed: ['History', 6],
} as const satisfies Record<Phase, readonly [Group, number]>

function priority({ receipt, channel, progress }: RepairInboxRow) {
  const phase = receipt.phase === 'ready' ? (progress?.phase ?? 'unavailable') : receipt.phase
  const value = priorities[phase]
  return !channel && value[0] !== 'History' ? priorities.orphaned : value
}

export function inboxGroup(row: RepairInboxRow): Group {
  return priority(row)[0]
}

export function filterRepairs(
  rows: RepairInboxRow[],
  group: ReturnType<typeof inboxGroup> | 'All',
  query: string,
): RepairInboxRow[] {
  const term = query.trim().toLowerCase()
  return rows
    .filter((row) => {
      if (group !== 'All' && inboxGroup(row) !== group) return false
      if (!term) return true
      const { receipt, channel, progress } = row
      return (
        receipt.title.toLowerCase().includes(term) ||
        receipt.branch.toLowerCase().includes(term) ||
        channel?.includes(term) ||
        (channel && ('#' + channel).startsWith(term)) ||
        receipt.head.startsWith(term) ||
        progress?.revision?.startsWith(term)
      )
    })
    .sort((a, b) => priority(a)[1] - priority(b)[1])
}
