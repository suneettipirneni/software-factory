import type { Task } from './types.ts'

export type Comparison =
  { tab: 'Closed' | 'Results' } | { tab: 'Files' | 'Steps'; query: string; focused: boolean }

type Event =
  | { type: 'open' | 'close' | 'focus' }
  | { type: 'tab'; value: string }
  | { type: 'search'; query: string }

export function compare(state: Comparison, event: Event): Comparison {
  if (event.type === 'close') return { tab: 'Closed' }
  if (state.tab === 'Closed') return event.type === 'open' ? { tab: 'Results' } : state
  if (event.type === 'tab') {
    if (event.value === 'Results') return { tab: 'Results' }
    if (event.value === 'Files' || event.value === 'Steps')
      return { tab: event.value, query: '', focused: false }
  }
  if ('query' in state) {
    if (event.type === 'search') return { ...state, query: event.query }
    if (event.type === 'focus') return { ...state, focused: !state.focused }
  }
  return state
}

export function comparePaths(rows: Task[]) {
  const files = rows.map(
    (t) => new Set(t.entries.filter((e) => e.kind === 'diff').map((e) => e.text)),
  )
  const shared = new Set(
    rows[0].repo === rows[1].repo ? [...files[0]].filter((path) => files[1].has(path)) : [],
  )
  return {
    shared,
    files: files.map((paths) => [
      ...shared,
      ...[...paths].filter((path) => !shared.has(path)).sort(),
    ]),
  }
}
