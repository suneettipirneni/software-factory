import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useProjectWork } from '../production/ProjectWork'
import { toast } from 'sonner'
import type { Task } from '../tasks/types'
import { request } from '../workspace/storage'
import { canGuide, ownsDraft, steeringDelivery, type ActiveComposer } from './steeringDelivery'

const delivery = steeringDelivery()
type Receipt = {
  status: 'pending' | 'accepted'
  requestId: string
  memory?: { status: 'updated' | 'unconfirmed' | 'listed'; message: string }
}

// A final journal frame can contain both the receipt and turn completion.
// The per-turn composer unmounts before its effect could see this frame.
export function useSteeringReceipts(tasks: Task[]) {
  useEffect(() => {
    for (const job of delivery.pendingJobs()) {
      const task = tasks.find((row) => row.job === job)
      if (!task) continue
      const result = delivery.transition(job, { type: 'observe', task })
      if (result === 'accepted' || result === 'closed') toast.dismiss('steering-' + job)
    }
  }, [tasks])
}

// Restore the original recipient if Team was closed during delivery.
export function usePendingRecipient(jobs: string[]) {
  return useSyncExternalStore(delivery.subscribe, () =>
    jobs.find((job) => delivery.read(job)?.owner === 'team'),
  )
}

export function useLiveSteering(
  task: Task,
  clearDraft: (sent: string) => void,
  owner: 'team' | 'inspector',
  draft?: string,
) {
  const { run } = useProjectWork()
  const job = task.job
  const notice = 'steering-' + job
  const pending = useSyncExternalStore(delivery.subscribe, () => delivery.read(job))
  const active = useRef<ActiveComposer>(undefined)
  useLayoutEffect(() => {
    active.current = { job, draft }
    return () => {
      active.current = undefined
    }
  }, [job, draft])
  async function deliver(text: string, blockerId?: string) {
    if (!job || !canGuide(task) || !text.trim() || active.current?.job !== job) return false
    if (text.trim().length > 16000) {
      toast.error('Steering messages can contain up to 16,000 characters.', { id: notice })
      return false
    }
    const prior = delivery.read(job)
    const retry = owner === 'team' && prior?.owner === 'team' && prior.phase === 'uncertain'
    const attempt = delivery.begin(
      job,
      owner,
      text,
      retry
        ? prior.accepted
        : (sent) => {
            // Keep the callback that captured the original draft revision. A newer
            // edit, even one changed back to identical text, owns its own revision.
            // Team.posting also checks the exact immutable draft object, so it
            // remains safe to acknowledge a Team draft once its button disappears.
            if (
              (owner === 'team' && !active.current) ||
              ownsDraft(active.current, job, owner, sent)
            )
              clearDraft(sent)
          },
      blockerId,
    )
    if (!attempt) {
      const prior = delivery.read(job)
      const source = prior?.owner === 'team' ? 'Team' : 'the inspector'
      toast.error(
        'An instruction from ' +
          source +
          ' is awaiting confirmation. Check the transcript before retrying.',
        { id: notice },
      )
      return false
    }
    toast.dismiss(notice)
    try {
      const receipt = await request<Receipt>('steer', {
        id: job,
        requestId: attempt.requestId,
        blockerId: attempt.blockerId,
        text,
      })
      if (receipt.status === 'accepted' && receipt.requestId === attempt.requestId) {
        const accepted = delivery.transition(job, { type: 'accept', attempt }) === 'accepted'
        if (receipt.memory && active.current?.job === job) {
          if (receipt.memory.status === 'updated') void run({ type: 'read' })
          const { status, message } = receipt.memory
          if (status === 'unconfirmed')
            toast.warning('Instruction sent. Memory unchanged.', { description: message })
          else
            toast.success(status === 'listed' ? 'Saved notes' : 'Instruction sent', {
              description: message,
              duration: status === 'listed' ? 10000 : 4000,
            })
        }
        return accepted
      }
    } catch (error) {
      if (error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError)) {
        if (delivery.transition(job, { type: 'reject', attempt }) === 'rejected')
          toast.error(error.message, { id: notice })
        return false
      }
    }
    if (delivery.transition(job, { type: 'uncertain', attempt }) === 'uncertain')
      toast.error('Delivery uncertain. Check the transcript before retrying.', { id: notice })
    return false
  }
  return { deliver, pending }
}

export function useSteering(task: Task, clearDraft: (sent: string) => void) {
  return useLiveSteering(task, clearDraft, 'inspector').deliver
}
