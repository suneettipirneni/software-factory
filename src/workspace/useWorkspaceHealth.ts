import { useEffect, useSyncExternalStore } from 'react'
import { connected, request, saveStatus } from './storage'
import { healthMonitor, workspaceSignal } from './healthMonitor'
import type { WorkspaceHealth } from '../../shared/workspaceHealth'

export const monitor = healthMonitor((input, signal) =>
  request<WorkspaceHealth>('workspace-health', input, signal),
)

// Poll only while visible. A terminal transition can expose a journal fault
// long before the next poll, so also check when the live session count drops.
export function useHealthChecks(running: number) {
  useEffect(() => {
    if (!connected) return
    const poll = () => {
      if (!document.hidden) void monitor.send('poll')
    }
    if (!document.hidden) void monitor.send('refresh')
    const timer = window.setInterval(poll, 30000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [running])
}
export function useWorkspaceSignal() {
  const health = useSyncExternalStore(monitor.subscribe, monitor.snapshot)
  const failed = useSyncExternalStore(saveStatus.subscribe, () =>
    saveStatus.snapshot().some((s) => s.phase === 'failed'),
  )
  return workspaceSignal(health, failed)
}
