import type { RepairReceipt } from '../../shared/repairReceipt'
import { DeliveryHistory } from '../transcript/DeliveryHistory'

export function TeamDeliveries({
  receipt,
  revision,
  disabled,
}: {
  receipt: RepairReceipt
  revision: string
  disabled?: boolean
}) {
  if (receipt.phase !== 'ready') return null
  const { root, project, id, target, head } = receipt
  return (
    <DeliveryHistory
      key={[id, root, target, revision, head, project].join(':')}
      team={{ root, project, id, target, head, revision }}
      disabled={disabled}
    />
  )
}
