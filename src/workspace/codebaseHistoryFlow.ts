import type { FileComparison, FileHistory } from '../../shared/codebase.ts'

export type HistoryState =
  | { phase: 'closed' }
  | { phase: 'loading' }
  | { phase: 'list'; list: FileHistory }
  | { phase: 'comparing'; list: FileHistory; hash: string }
  | { phase: 'comparison'; list: FileHistory; diff: FileComparison }
  | { phase: 'failed'; message: string; list?: FileHistory }
type Event =
  | { type: 'open' | 'close' | 'back' | 'reload' }
  | { type: 'select'; hash: string }
  | { type: 'listed'; request: HistoryState; list: FileHistory }
  | { type: 'compared'; request: HistoryState; diff: FileComparison }
  | { type: 'failed'; request: HistoryState; message: string }
export function historyFlow(state: HistoryState, event: Event): HistoryState {
  switch (event.type) {
    case 'open':
      return state.phase === 'closed' ? { phase: 'loading' } : state
    case 'close':
      return { phase: 'closed' }
    case 'reload':
      return state.phase === 'failed' || state.phase === 'list' ? { phase: 'loading' } : state
    case 'back':
      return 'list' in state && state.list ? { phase: 'list', list: state.list } : state
    case 'select':
      if (
        state.phase !== 'list' ||
        !state.list.head ||
        !state.list.commits.some((c) => c.hash === event.hash)
      )
        return state
      return { phase: 'comparing', list: state.list, hash: event.hash }
    case 'listed':
      return state === event.request && state.phase === 'loading'
        ? { phase: 'list', list: event.list }
        : state
    case 'compared':
      return state === event.request &&
        state.phase === 'comparing' &&
        event.diff.hash === state.hash
        ? { phase: 'comparison', list: state.list, diff: event.diff }
        : state
    case 'failed':
      return state === event.request && (state.phase === 'loading' || state.phase === 'comparing')
        ? {
            phase: 'failed',
            message: event.message,
            list: state.phase === 'comparing' ? state.list : undefined,
          }
        : state
  }
}
export function commitBrief(path: string, hash: string, objective: string, refs: string[]) {
  const line = 'Investigate local commit ' + hash + ' for ' + JSON.stringify(path) + '.'
  const text = objective.split('\n').includes(line)
    ? objective
    : [objective, line].filter(Boolean).join('\n')
  const locations = refs.includes(path) ? refs : [...refs, path]
  if (locations.length > 12 || text.length > 3600) return
  return { text, locations }
}
