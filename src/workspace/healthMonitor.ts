import { volumePressure } from '../../shared/diskUsage.ts'
import type { HealthRequest, WorkspaceHealth } from '../../shared/workspaceHealth.ts'

export type HealthState =
  | { phase: 'idle'; last?: undefined }
  | { phase: 'checking' | 'repairing'; last?: WorkspaceHealth }
  | { phase: 'failed'; last?: WorkspaceHealth; message: string }
  | { phase: 'ready'; last: WorkspaceHealth; receipt?: 'recovered' | 'incomplete' }

type Action = 'poll' | 'refresh' | 'retry-journal'
type Read = (input: HealthRequest, signal: AbortSignal) => Promise<WorkspaceHealth>

// A checkout owns one monitor for the page lifetime. Closing a dialog must
// not cancel a repair or let an earlier poll overwrite its result.
export function healthMonitor(read: Read) {
  let state: HealthState = { phase: 'idle' }
  const listeners = new Set<() => void>()
  function publish(next: HealthState) {
    state = next
    for (const listener of listeners) listener()
  }
  async function send(action: Action) {
    if (state.phase === 'repairing' || (action === 'poll' && state.phase === 'checking')) return
    const last = state.last
    const retry = action === 'retry-journal'
    if (retry && last?.journal.phase !== 'pending') return
    const loading: HealthState = { phase: retry ? 'repairing' : 'checking', last }
    publish(loading)
    try {
      const result = await read(
        { action: retry ? 'retry-journal' : 'status' },
        AbortSignal.timeout(10000),
      )
      if (state !== loading) return
      const receipt = retry
        ? result.journal.phase === 'pending'
          ? 'incomplete'
          : 'recovered'
        : undefined
      publish({ phase: 'ready', last: result, receipt })
    } catch (error) {
      if (state !== loading) return
      publish({
        phase: 'failed',
        last,
        message: retry
          ? 'Journal retry unconfirmed. Refresh to check what was saved.'
          : error instanceof Error
            ? error.message
            : 'Could not check workspace storage.',
      })
    }
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    send,
  }
}

export function pressure(health: WorkspaceHealth) {
  const { checkout, journal } = health.disk
  const readings = [volumePressure(checkout)]
  if (journal.phase !== 'memory') readings.push(volumePressure(journal))
  if (readings.includes('critical')) return 'critical'
  if (readings.includes('low')) return 'low'
  if (readings.includes('unknown')) return 'unknown'
  return 'normal'
}

export function workspaceSignal(state: HealthState, failed: boolean) {
  if (failed) return { tone: 'danger', label: 'Save failed' }
  if (state.last?.journal.phase === 'pending') return { tone: 'danger', label: 'Journal pending' }
  if (state.phase === 'failed') return { tone: 'warning', label: 'Check storage' }
  if (state.last) {
    const level = pressure(state.last)
    if (level === 'critical') return { tone: 'danger', label: 'Disk critical' }
    if (level === 'low') return { tone: 'warning', label: 'Low disk space' }
    if (level === 'unknown') return { tone: 'warning', label: 'Space unknown' }
  }
  return { tone: 'normal', label: 'Local workspace' }
}
