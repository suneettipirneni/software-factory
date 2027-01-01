import type { Task } from './types'

export function matches(t: Task, filter: string) {
  switch (filter) {
    case 'All':
      return true
    case 'Active':
      return (
        !t.paused &&
        t.outcome !== 'paused' &&
        (t.stage === 'Planning' || t.stage === 'Building' || t.stage === 'Testing') &&
        (t.source !== 'Transcript' || !!t.following)
      )
    case 'Snoozed':
      return !!t.snooze && t.snooze > Date.now()
    case 'Interrupted':
      return t.outcome === 'interrupted'
    case 'Recovered':
      return !!t.job && t.recoveredJob === t.job
    case 'Failed':
      return t.outcome === 'failed'
    case 'Failed commands':
      // Reproducing a failing test is normal even in a successful delivery.
      return t.entries.some((e) => e.kind === 'tool' && e.toolState === 'output-error')
    case 'Missing evidence':
      return t.stage === 'Review' && !t.evidence?.trim()
    case 'Open threads':
      return !!t.comments?.some((c) => !c.resolved)
    case 'Unchecked':
      return t.stage === 'Review' && (!t.acceptance?.length || t.acceptance.some((c) => !c.done))
    case 'Approved':
      return t.decision === 'Approved'
    case 'With changes':
      return t.entries.some((e) => e.kind === 'diff')
    case 'Paused':
      return !!t.paused || t.outcome === 'paused'
    case 'Pinned':
      return !!t.pinned
    default:
      return t.stage === filter || t.source === filter
  }
}
