import { useEffect, useMemo, useReducer, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { request } from '../workspace/storage'
import { repairPatches } from './repairPatches'
import { approvalProof, repairRead } from './repairReviewFlow'
import { DeliveryHistory } from './DeliveryHistory'
import { RepairReceipt } from './RepairReceipt'
import { RepairScope } from './RepairScope'
import type { Task } from '../tasks/types'
import type { Goal } from '../../shared/loops'
import type { RepairReview } from '../../shared/repairChanges'

export function useRepairChanges(
  task: Task,
  goals: Goal[],
  directory: string | undefined,
  inspect: (path: string) => void,
) {
  const goal = goals.find((g) => g.id === task.goal && g.repo === task.repo)
  const final = goal?.steps.at(-1)
  const id =
    goal?.repair &&
    goal.status === 'review' &&
    final?.role === 'Reviewer' &&
    final.job === task.job &&
    final.id === task.id &&
    !task.following
      ? goal.id
      : undefined
  const summaryRef = useRef<HTMLButtonElement>(null)
  const [state, send] = useReducer(repairRead, { phase: 'idle' })
  useEffect(() => {
    if (id) send({ type: 'load', read: { goal: id, selected: [] } })
    else send({ type: 'leave' })
  }, [id])
  const read = state.phase === 'loading' ? state.read : undefined
  useEffect(() => {
    if (!read || id !== read.goal) return
    const controller = new AbortController()
    request<RepairReview>('repair-changes', { id, selected: read.selected }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) send({ type: 'received', read, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          send({
            type: 'failed',
            read,
            message: error instanceof Error ? error.message : 'The repair checkout is unavailable.',
          })
      })
    return () => controller.abort()
  }, [read, id])

  const data = 'data' in state && state.goal === id ? state.data : undefined
  const head = id && goal?.repair?.topic.head
  const view = useMemo(() => {
    if (!head || !directory) return task
    return { ...task, entries: repairPatches(task.entries, directory, head, data) }
  }, [task, directory, data, head])
  if (!id) return { view }
  const select = (selected: string[]) => send({ type: 'load', read: { goal: id, selected } })
  // A receipt or retry action disappears on load. Keep keyboard focus
  // on the same checkout while the new preview is being prepared.
  const reload = (ids: string[]) => {
    summaryRef.current?.focus()
    select(ids)
  }
  const proof = approvalProof(state, id)
  const approved = task.decision === 'Approved'
  const recorded = approved ? task.repairProof : undefined
  const failed = state.phase === 'failed' && state.read.goal === id
  const visible = data ?? ('read' in state && state.read.goal === id ? state.previous : undefined)
  const status = (
    <div className="max-h-[min(38dvh,20rem)] shrink-0 overflow-y-auto text-xs">
      {head && !recorded && (
        <div className="flex px-2 pt-1">
          <DeliveryHistory key={id} goal={id} head={head} />
        </div>
      )}
      {recorded && head && (
        <RepairReceipt id={id} head={head} proof={recorded} data={data} select={reload} />
      )}
      {visible && (
        <RepairScope
          summaryRef={summaryRef}
          data={visible}
          selected={read?.selected ?? visible.additions.map((p) => p.id)}
          acknowledged={state.phase === 'ready' && state.acknowledged}
          disabled={!data}
          readOnly={approved}
          requireReview={state.phase === 'changed' || state.phase === 'stale'}
          onSelect={select}
          onAcknowledge={(value) => send({ type: 'acknowledge', value })}
          refresh={() => select(visible.additions.map((p) => p.id))}
          inspect={inspect}
        />
      )}
      {data ? (
        <>
          {state.phase === 'changed' && !approved && (
            <div role="status" className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
              <span>
                Files changed since the last preview. Check the new patch and test results.
              </span>
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  summaryRef.current?.focus()
                  send({ type: 'confirm' })
                }}
              >
                I reviewed this revision
              </Button>
            </div>
          )}
          {state.phase === 'stale' && (
            <div role="alert" className="border-b px-3 py-2 text-destructive">
              <p className="wrap-anywhere">{state.message}</p>
              <Button
                className="mt-1 text-foreground"
                variant="outline"
                size="xs"
                onClick={() => reload(data.additions.map((p) => p.id))}
              >
                Refresh preview
              </Button>
            </div>
          )}
        </>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <p role="alert" className="w-full wrap-anywhere">
            {state.message}
          </p>
          <Button size="xs" variant="outline" onClick={() => reload(state.read.selected)}>
            Retry preview
          </Button>
          {!!state.read.selected.length && (
            <Button variant="ghost" size="xs" onClick={() => reload([])}>
              Clear selection
            </Button>
          )}
        </div>
      ) : (
        <div role="status" className="flex gap-2 px-3 py-2">
          <Spinner />
          Checking checkout…
        </div>
      )}
    </div>
  )
  const block = proof
    ? undefined
    : state.phase === 'ready'
      ? 'Include or acknowledge excluded files.'
      : state.phase === 'changed'
        ? 'Review the changed files.'
        : failed || state.phase === 'stale'
          ? 'Refresh the checkout to approve.'
          : 'Checking the repair checkout…'
  return {
    view,
    status,
    proof,
    block,
    reject: (message: string) => {
      if (proof) send({ type: 'rejected', revision: proof.revision, message })
    },
  }
}
