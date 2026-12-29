import { useEffect, useRef, useState } from 'react'
import { MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { headers, workspaceId, switchWorkspace, flushWrites } from '../workspace/storage'
import type { RepairOrigin } from '../../shared/repairs'
import { repairProgress } from '../../shared/repairProgress'

type ReturnState = 'idle' | 'checking' | 'switching' | 'failed'
export function RepairReturn({ origin }: { origin: RepairOrigin }) {
  const [phase, set] = useState<ReturnState>('idle')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const busy = phase === 'checking' || phase === 'switching'
  async function visit() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const current = () => !controller.signal.aborted
    const { workspace, id, root } = origin
    set('checking')
    try {
      await flushWrites()
      if (!current()) return
      const response = await fetch('/api/repairs', {
        signal: controller.signal,
        method: 'POST',
        headers: { ...headers, 'X-Factory-Workspace': workspace },
        body: JSON.stringify({ action: 'progress', root, id, target: workspaceId }),
      })
      if (!response.ok || repairProgress.parse(await response.json()).phase === 'unavailable')
        throw Error()
      if (!current()) return
      set('switching')
      await switchWorkspace(workspace, current, { root, id })
    } catch {
      if (current()) {
        active.current = null
        set('failed')
      }
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={visit} aria-disabled={busy}>
        {busy ? <Spinner /> : <MessagesSquare />}{' '}
        {phase === 'checking'
          ? 'Checking source…'
          : phase === 'switching'
            ? 'Opening Team…'
            : 'Open source thread'}
      </Button>
      {phase === 'failed' && (
        <span role="alert" className="text-xs text-destructive">
          Could not return to Team. Check saved edits and both worktrees before retrying.
        </span>
      )}
    </div>
  )
}
