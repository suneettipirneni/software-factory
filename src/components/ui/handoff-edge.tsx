import type { assignmentOrigin } from '../../goals/assignment'

type Origin = ReturnType<typeof assignmentOrigin>['kind']
type Edge = 'handoff' | 'active' | 'retry' | 'operator'

// The sender takes precedence over the destination's activity. A reply to
// a blocker or a user-directed restart is not an agent-to-agent retry.
export function handoffKind(
  origin: Origin,
  previous: number | undefined,
  cycle: number,
  live: boolean,
  route?: 'retry' | 'trial',
): Edge | undefined {
  if (origin === 'start' || previous === undefined || cycle < previous || cycle > previous + 1)
    return
  if (origin !== 'agent') return 'operator'
  if (cycle === previous + 1 && route === 'retry') return 'retry'
  return live ? 'active' : 'handoff'
}

export type CycleSelection = { phase: 'latest' } | { phase: 'history'; cycle: number }
type SelectCycle = { type: 'select'; cycle: number; observed: number } | { type: 'refresh' }
export function cycleSelection(
  state: CycleSelection,
  latest: number,
  event: SelectCycle,
): CycleSelection {
  if (event.type === 'refresh')
    return state.phase === 'history' && state.cycle >= latest ? { phase: 'latest' } : state
  if (
    event.observed !== latest ||
    !Number.isSafeInteger(event.cycle) ||
    event.cycle < 1 ||
    event.cycle > latest
  )
    return state
  return event.cycle === latest ? { phase: 'latest' } : { phase: 'history', cycle: event.cycle }
}

export function graphTarget<T>(nodes: T[], current: T, key: string) {
  const index = nodes.indexOf(current)
  if (index < 0) return
  switch (key) {
    case 'ArrowLeft':
      return nodes[index - 1]
    case 'ArrowRight':
      return nodes[index + 1]
    case 'Home':
      return nodes[0]
    case 'End':
      return nodes.at(-1)
  }
}

export function HandoffEdge({
  kind,
  vertical = false,
}: {
  kind: Edge | undefined
  vertical?: boolean
}) {
  if (!kind) return null
  return (
    <svg
      aria-hidden="true"
      className="handoff-edge"
      data-kind={kind}
      data-vertical={vertical || undefined}
      viewBox="0 0 32 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 8H28" />
      <circle cx="3" cy="8" r="2" fill="var(--card)" />
      <path d="m24 4 4 4-4 4" />
    </svg>
  )
}
