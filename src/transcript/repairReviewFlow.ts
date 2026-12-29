import { excludedFiles, type RepairReview, type RepairProof } from '../../shared/repairChanges.ts'

type Read = { goal: string; selected: string[] }
type Snapshot = { goal: string; data: RepairReview }
export type RepairRead =
  | { phase: 'idle' }
  | { phase: 'loading'; read: Read; needsConfirmation: boolean; previous?: RepairReview }
  | {
      phase: 'failed'
      read: Read
      message: string
      needsConfirmation: boolean
      previous?: RepairReview
    }
  | ({ phase: 'ready'; acknowledged: boolean } & Snapshot)
  | ({ phase: 'changed' } & Snapshot)
  | ({ phase: 'stale'; message: string } & Snapshot)

type Event =
  | { type: 'leave' }
  | { type: 'load'; read: Read }
  | { type: 'received'; read: Read; data: RepairReview }
  | { type: 'failed'; read: Read; message: string }
  | { type: 'rejected'; revision: string; message: string }
  | { type: 'confirm' }
  | { type: 'acknowledge'; value: boolean }

export function hasMatchingSelection(data: RepairReview, selected: string[]) {
  const available = new Map(data.untracked.map((f) => [f.id, f.path]))
  const ids = new Set(data.additions.map((f) => f.id))
  return (
    available.size === data.untracked.length &&
    new Set(selected).size === selected.length &&
    data.additions.length === selected.length &&
    ids.size === selected.length &&
    selected.every((id) => ids.has(id)) &&
    data.additions.every((f) => available.get(f.id) === f.path)
  )
}

function changed(before: RepairReview, after: RepairReview) {
  if (before.revision === after.revision) return false
  // Adding a preview changes the receipt on its own. Still surface any
  // simultaneous edits to the patches already on screen.
  const next = new Map(after.additions.map((p) => [p.id, p.patch]))
  const sameSelection = hasMatchingSelection(
    after,
    before.additions.map((p) => p.id),
  )
  return (
    sameSelection ||
    before.hidden !== after.hidden ||
    before.omitted !== after.omitted ||
    JSON.stringify(before.files) !== JSON.stringify(after.files) ||
    JSON.stringify(before.untracked) !== JSON.stringify(after.untracked) ||
    before.additions.some((p) => next.has(p.id) && next.get(p.id) !== p.patch)
  )
}

export function repairRead(state: RepairRead, event: Event): RepairRead {
  switch (event.type) {
    case 'leave':
      return { phase: 'idle' }
    case 'load': {
      const previous =
        'data' in state && state.goal === event.read.goal
          ? state.data
          : 'read' in state && state.read.goal === event.read.goal
            ? state.previous
            : undefined
      const needsConfirmation =
        !!previous &&
        (state.phase === 'changed' ||
          state.phase === 'stale' ||
          ('needsConfirmation' in state && state.needsConfirmation))
      return { phase: 'loading', read: event.read, previous, needsConfirmation }
    }
    case 'failed':
      return state.phase === 'loading' && state.read === event.read
        ? { ...state, phase: 'failed', message: event.message }
        : state
    case 'received': {
      if (state.phase !== 'loading' || state.read !== event.read) return state
      if (!hasMatchingSelection(event.data, event.read.selected))
        return {
          ...state,
          phase: 'failed',
          message: 'The file selection changed. Refresh the checkout.',
        }
      const result = { goal: state.read.goal, data: event.data }
      if (state.needsConfirmation || (state.previous && changed(state.previous, event.data)))
        return { phase: 'changed', ...result }
      return { phase: 'ready', ...result, acknowledged: false }
    }
    case 'confirm':
      return state.phase === 'changed' ? { ...state, phase: 'ready', acknowledged: false } : state
    case 'acknowledge':
      return state.phase === 'ready' && excludedFiles(state.data) > 0
        ? { ...state, acknowledged: event.value }
        : state
    case 'rejected':
      return state.phase === 'ready' && state.data.revision === event.revision
        ? { phase: 'stale', goal: state.goal, data: state.data, message: event.message }
        : state
  }
}

export function approvalProof(state: RepairRead, goal: string): RepairProof | undefined {
  if (
    state.phase !== 'ready' ||
    state.goal !== goal ||
    (excludedFiles(state.data) > 0 && !state.acknowledged)
  )
    return
  return {
    revision: state.data.revision,
    selected: state.data.additions.map((f) => f.id),
    acknowledged: state.acknowledged,
  }
}

// Compare like for like. Different preview choices are not evidence of edits.
export function compareApproval(proof: RepairProof, data: RepairReview) {
  const available = new Map(data.untracked.map((file) => [file.id, file.path]))
  const paths: string[] = []
  for (const id of proof.selected) {
    const path = available.get(id)
    if (!path) return { phase: 'unavailable' } as const
    paths.push(path)
  }
  if (!hasMatchingSelection(data, proof.selected))
    return { phase: 'different-selection', paths } as const
  return data.revision === proof.revision
    ? ({ phase: 'matches' } as const)
    : ({ phase: 'changed' } as const)
}
