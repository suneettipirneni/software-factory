import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import { repairProgress } from '../../shared/repairProgress'
import type { RepairReceipt } from '../../shared/repairReceipt'
import { request } from '../workspace/storage'
import { repairMonitor, type MonitorState } from './repairMonitor'
import { RepairProgressView } from './RepairProgressView'

export function RepairStatus({
  receipt,
  open,
  expanded,
  toggle,
}: {
  receipt: RepairReceipt
  open: () => void
  expanded: boolean
  toggle: (value: boolean) => void
}) {
  const { root, id, branch, title } = receipt
  const target = receipt.phase === 'ready' ? receipt.target : undefined
  const [state, render] = useState<MonitorState>({ phase: 'closed' })
  const monitor = useMemo(
    () =>
      repairMonitor(
        async (signal) =>
          repairProgress.parse(
            await request('repairs', { action: 'progress', root, id, target }, signal),
          ),
        render,
      ),
    [root, id, target],
  )
  useEffect(() => {
    if (!expanded || !target) return
    const poll = () => {
      if (document.visibilityState === 'visible') void monitor.poll()
    }
    void monitor.read()
    document.addEventListener('visibilitychange', poll)
    const timer = setInterval(poll, 5000)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
      monitor.close()
    }
  }, [monitor, expanded, target])
  const data = 'data' in state ? state.data : undefined
  return (
    <Collapsible open={expanded} onOpenChange={toggle} className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="group min-w-0 flex-1 justify-start"
            aria-label={'Fix status for ' + branch}
            title={title}
          >
            <ChevronRight className="size-3.5 transition-transform group-aria-expanded:rotate-90 motion-reduce:transition-none" />
            <code className="truncate">{branch}</code>
          </Button>
        </CollapsibleTrigger>
        {data?.phase !== 'discarded' && (
          <Button size="xs" variant="ghost" onClick={open}>
            Open fix
            <ArrowUpRight />
          </Button>
        )}
      </div>
      <CollapsibleContent>
        {data ? (
          <RepairProgressView
            receipt={receipt}
            progress={data}
            busy={state.phase === 'refreshing'}
            refresh={monitor.read}
            open={open}
          />
        ) : state.phase === 'failed' ? (
          <div role="alert" className="flex items-center justify-between gap-1 px-1">
            Could not check this fix.
            <Button size="xs" variant="outline" onClick={monitor.read}>
              Retry status
            </Button>
          </div>
        ) : (
          <div role="status" className="flex items-center gap-1.5 p-1.5">
            <Spinner />
            Checking fix…
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
