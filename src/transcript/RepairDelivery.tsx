import { useLayoutEffect, useReducer, useRef } from 'react'
import type { RepairReview } from '../../shared/repairChanges'
import { deliveryRequest } from '../../shared/repairDelivery'
import type { ScopeList } from '../../shared/scopes'
import { flushWrites, request, switchWorkspace, workspaceId } from '../workspace/storage'
import { downloadPatch } from '../workspace/downloadPatch'
import { RepairDeliveryView } from './RepairDeliveryView'
import { confirmDelivery, confirmDestination, deliveryTransition } from './repairDeliveryFlow'

export function RepairDelivery({
  id,
  head,
  review,
}: {
  id: string
  head: string
  review: RepairReview
}) {
  const [state, send] = useReducer(deliveryTransition, { phase: 'idle' })
  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => active.current?.abort(), [])
  async function run(event: { type: 'submit'; branch?: string } | { type: 'open' }) {
    if (active.current) return
    const next = deliveryTransition(state, event)
    if (next === state) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    send(event)
    try {
      await flushWrites()
      if (signal.aborted) return
      if (next.phase === 'opening') {
        const list = await request<ScopeList>('projects', { action: 'list' }, signal)
        if (signal.aborted) return
        confirmDestination(list, workspaceId, next.checkout)
        await switchWorkspace(next.checkout.id, () => !signal.aborted, { tree: 'staged' })
        return
      }
      const pin = { id, head, revision: review.revision }
      const { data } = deliveryRequest.safeParse(
        next.phase === 'staging'
          ? { ...pin, action: 'stage', attempt: crypto.randomUUID(), branch: next.branch }
          : { ...pin, action: 'download' },
      )
      if (!data) throw Error('Check the branch name and refresh the approval if needed.')
      const raw = await request('repair-delivery', data, signal)
      if (signal.aborted) return
      const delivered = confirmDelivery(data, raw, workspaceId, () =>
        [...review.files, ...review.additions].map((file) => file.patch).join(''),
      )
      if (delivered.action === 'download') {
        downloadPatch(delivered.patch, 'factory-fix-' + review.revision.slice(0, 12) + '.patch')
        send({ type: 'downloaded' })
      } else send({ type: 'created', checkout: delivered.checkout, result: delivered.result })
    } catch (error) {
      if (!signal.aborted)
        send({
          type: 'failed',
          message: error instanceof Error ? error.message : 'Delivery unavailable.',
        })
    } finally {
      active.current = null
    }
  }
  return (
    <RepairDeliveryView
      review={review}
      head={head}
      state={state}
      submit={(branch) => void run({ type: 'submit', branch })}
      open={() => void run({ type: 'open' })}
      dismiss={() => send({ type: 'dismiss' })}
    />
  )
}
