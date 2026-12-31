import { blockers } from '../../shared/deliveries.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import type { Task } from './types.ts'

export const groups = ['None', 'Stage', 'Project', 'Agent', 'Folder', 'Source'] as const
export type Group = (typeof groups)[number]
export const columns = ['Agent', 'Changes', 'Duration'] as const
export type Column = (typeof columns)[number]
export type Display = { group: Group; compact: boolean; hidden: Column[] }
export const defaults: Display = { group: 'None', compact: false, hidden: [] }

export function readDisplay(raw: string | null): Display {
  try {
    const value = JSON.parse(raw || '{}')
    return {
      group: groups.includes(value.group) ? value.group : 'None',
      compact: value.compact === true,
      hidden: columns.filter((c) => Array.isArray(value.hidden) && value.hidden.includes(c)),
    }
  } catch {
    return defaults
  }
}

export function groupRows<T extends Pick<Task, 'stage' | 'repo' | 'folder' | 'source'>>(
  rows: T[],
  group: Group,
  agent: (t: T) => string,
) {
  const result = new Map<string, T[]>()
  for (const row of rows) {
    const key =
      group === 'Stage'
        ? row.stage
        : group === 'Agent'
          ? agent(row)
          : group === 'Folder'
            ? row.folder || ''
            : group === 'Project'
              ? row.repo
              : group === 'Source'
                ? row.source
                : ''
    const bucket = result.get(key)
    if (bucket) bucket.push(row)
    else result.set(key, [row])
  }
  return [...result]
}

export function queueSignal(t: Task, projectRows: Task[], complete: boolean) {
  if (t.stage === 'Queued' && t.source === 'Local') {
    const pending = blockers(t, projectRows)
    if (!pending.length) return { kind: 'Ready', text: 'Ready to start' }
    const confirmed = pending.filter(
      (id) => complete || projectRows.some((p) => p.repo === t.repo && p.id === id),
    )
    if (!confirmed.length)
      return {
        kind: 'Unknown',
        text: 'Check prerequisites · ' + pending.map(sessionCode).join(', '),
      }
    return { kind: 'Blocked', text: 'Waiting for ' + confirmed.map(sessionCode).join(', ') }
  }
  if (t.following)
    return { kind: 'Live', text: t.entries.at(-1)?.reconnecting ? 'Reconnecting…' : 'Live' }
  if (t.stage !== 'Done' && ['failed', 'stopped', 'interrupted'].includes(t.outcome || ''))
    return { kind: 'Inspect', text: 'Inspect transcript' }
  return undefined
}

export type Selection = { ids: number[]; anchor?: number }
type Event =
  | { type: 'clear' }
  | { type: 'reconcile' }
  | { type: 'batch'; ids: number[]; checked: boolean }
  | { type: 'toggle'; id: number; range: boolean }

export function transition(state: Selection, visible: number[], event: Event): Selection {
  if (event.type === 'clear') return { ids: [] }
  const allowed = new Set(visible)
  const ids = new Set(state.ids.filter((id) => allowed.has(id)))
  let anchor = state.anchor !== undefined && allowed.has(state.anchor) ? state.anchor : undefined
  if (event.type === 'batch') {
    for (const id of event.ids)
      if (allowed.has(id)) {
        if (event.checked) ids.add(id)
        else ids.delete(id)
      }
    anchor = undefined
  }
  if (event.type === 'toggle' && allowed.has(event.id)) {
    const start = visible.indexOf(event.range ? (anchor ?? event.id) : event.id)
    const end = visible.indexOf(event.id)
    const remove = ids.has(event.id)
    for (const id of visible.slice(Math.min(start, end), Math.max(start, end) + 1)) {
      if (remove) ids.delete(id)
      else ids.add(id)
    }
    if (!event.range || anchor === undefined) anchor = event.id
  }
  if (event.type === 'reconcile' && ids.size === state.ids.length && anchor === state.anchor)
    return state
  return { ids: [...ids], anchor }
}

export function canSnooze(rows: Task[]) {
  return (
    rows.length > 0 &&
    rows.every((t) => t.stage === 'Review' && !t.following && (!t.snooze || t.snooze <= Date.now()))
  )
}
