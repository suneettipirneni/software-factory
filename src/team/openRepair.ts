import type { RepairReceipt } from '../../shared/repairReceipt'
import { flushWrites, request, switchWorkspace } from '../workspace/storage'

export async function openRepair(
  receipt: RepairReceipt,
  current: () => boolean,
  channel?: string,
  signal?: AbortSignal,
) {
  if (receipt.phase !== 'ready') throw Error('This repair is not ready.')
  await flushWrites()
  if (!current()) return
  const { target } = await request<{ target: string }>(
    'repairs',
    { action: 'open', id: receipt.id, root: receipt.root, channel },
    signal,
  )
  if (!current()) return
  if (target !== receipt.target) throw Error('The repair checkout changed.')
  await switchWorkspace(target, current, receipt.id)
}
