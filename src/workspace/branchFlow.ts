import type { BranchComparison, BranchRefs, BranchSelection } from '../../shared/branchReview.ts'
import { branchTopic, type BranchTopic } from '../../shared/branchTopic.ts'

export function shortRef(ref: string) {
  return ref === 'HEAD' ? 'Detached HEAD' : ref.replace(/^refs\/(heads|remotes)\//, '')
}
export function revision({ branch, head, base, tip }: BranchSelection): BranchSelection {
  return { branch, head, base, tip }
}
export function sameRevision(a: BranchSelection, b: BranchSelection) {
  return a.head === b.head && a.branch === b.branch && a.base === b.base && a.tip === b.tip
}

type Load = { phase: 'loading'; pinned?: BranchTopic; preferred?: string }
type Compare = {
  phase: 'comparing'
  refs: BranchRefs
  selection: BranchSelection
  pinned?: BranchTopic
}
export type BranchState =
  | Load
  | Compare
  | { phase: 'choose'; refs: BranchRefs }
  | { phase: 'failed'; message: string; refs?: BranchRefs; base?: string; pinned?: BranchTopic }
  | { phase: 'stale'; refs: BranchRefs; pinned: BranchTopic }
  | { phase: 'ready'; refs: BranchRefs; data: BranchComparison; selected: string[] }

type Event =
  | { type: 'loaded'; request: Load; refs: BranchRefs }
  | { type: 'compared'; request: Compare; data: BranchComparison }
  | { type: 'failed'; request: Load | Compare; message: string }
  | { type: 'base'; ref: string }
  | { type: 'select'; ids: string[] }
  | { type: 'refresh' | 'latest' }

export function initialBranch(pinned?: BranchTopic): BranchState {
  return { phase: 'loading', pinned }
}

function compare(refs: BranchRefs, base?: string, pinned?: BranchTopic): BranchState {
  const entry = refs.refs.find((r) => r.ref === base)
  if (!entry || !base) return pinned ? { phase: 'stale', refs, pinned } : { phase: 'choose', refs }
  const selection = { branch: refs.branch, head: refs.head, base, tip: entry.oid }
  if (pinned && !sameRevision(selection, pinned)) return { phase: 'stale', refs, pinned }
  return { phase: 'comparing', refs, selection, pinned }
}

export function currentBase(state: BranchState) {
  switch (state.phase) {
    case 'ready':
      return state.data.base
    case 'comparing':
      return state.selection.base
    case 'loading':
      return state.pinned?.base ?? state.preferred
    case 'failed':
      return state.pinned?.base ?? state.base
    case 'stale':
      return state.pinned.base
  }
}

// A Team link is a receipt. Never silently replace it with the latest ref or
// broaden a targeted review to the full branch if some paths are missing.
export function branchFlow(state: BranchState, event: Event): BranchState {
  switch (event.type) {
    case 'select':
      if (
        state.phase !== 'ready' ||
        event.ids.length > 20 ||
        new Set(event.ids).size !== event.ids.length ||
        event.ids.some((id) => !state.data.files.some((f) => f.id === id))
      )
        return state
      return { ...state, selected: event.ids }
    case 'refresh':
      return {
        phase: 'loading',
        pinned:
          state.phase === 'ready' && state.selected.length
            ? {
                ...revision(state.data),
                ancestor: state.data.ancestor,
                paths: state.data.files
                  .filter((f) => state.selected.includes(f.id))
                  .map((f) => f.path),
              }
            : 'pinned' in state
              ? state.pinned
              : undefined,
        preferred: currentBase(state),
      }
    case 'latest':
      return state.phase === 'stale' || state.phase === 'failed'
        ? { phase: 'loading', preferred: currentBase(state) }
        : state
    case 'base':
      // Re-selecting the same ref must not drop a Team pin during a pending
      // or failed read. Retry uses refresh and retains that original scope.
      if (currentBase(state) === event.ref) return state
      return 'refs' in state && state.refs && state.refs.refs.some((r) => r.ref === event.ref)
        ? compare(state.refs, event.ref)
        : state
    case 'loaded': {
      if (state.phase !== 'loading' || state !== event.request) return state
      const { refs } = event
      const preferred =
        state.pinned?.base ??
        state.preferred ??
        [
          'refs/heads/main',
          'refs/heads/master',
          'refs/remotes/origin/main',
          'refs/remotes/origin/master',
        ].find((name) => refs.refs.some((r) => r.ref === name))
      return compare(refs, preferred, state.pinned)
    }
    case 'failed':
      if (state !== event.request) return state
      return {
        phase: 'failed',
        message: event.message,
        pinned: event.request.pinned,
        base: currentBase(state),
        refs: event.request.phase === 'comparing' ? event.request.refs : undefined,
      }
    case 'compared': {
      if (state.phase !== 'comparing' || state !== event.request) return state
      const { refs, pinned, selection } = state
      const { data } = event
      if (!sameRevision(data, selection))
        return {
          phase: 'failed',
          message: 'Branch changed. Refresh the comparison.',
          refs,
          pinned,
          base: selection.base,
        }
      const selected = pinned
        ? data.files.filter((file) => pinned.paths.includes(file.path)).map((file) => file.id)
        : []
      if (pinned && (data.ancestor !== pinned.ancestor || selected.length !== pinned.paths.length))
        return { phase: 'stale', refs, pinned }
      return { phase: 'ready', refs, data, selected }
    }
  }
}

export function reviewTopic(data: BranchComparison, selected: string[]) {
  const paths = data.files.filter((file) => selected.includes(file.id)).map((file) => file.path)
  if (paths.length !== selected.length) return
  const result = branchTopic.safeParse({ ...revision(data), ancestor: data.ancestor, paths })
  return result.success ? result.data : undefined
}

export function checkSnapshot(topic: BranchTopic, data: BranchComparison) {
  if (
    !sameRevision(topic, data) ||
    topic.ancestor !== data.ancestor ||
    topic.paths.some((path) => !data.files.some((file) => file.path === path))
  )
    throw Error('This comparison changed. Refresh and review the new commits.')
}
