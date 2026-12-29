import { runPhase } from '../tasks/activity.ts'
import type { Task, Stage } from '../tasks/types.ts'

export type Zone = Exclude<Stage, 'Done'> | 'Friction'
export const sequence: Zone[] = ['Queued', 'Planning', 'Building', 'Testing', 'Review', 'Friction']

export type FloorView = {
  mode: 'normal' | 'quiet'
  target: { kind: 'floor' } | { kind: 'phase'; zone: Zone; worker?: number }
}
export const initialView: FloorView = { mode: 'normal', target: { kind: 'floor' } }
type Event =
  | { type: 'home' | 'toggleQuiet' }
  | { type: 'select'; zone: Zone; worker?: number }
  | { type: 'step'; by: number }

export function resolveView(view: FloorView, tasks: Task[]) {
  const target = view.target
  const tracked = target.kind === 'phase' && tasks.find((t) => t.id === target.worker)
  const phase =
    tracked && tracked.stage !== 'Done'
      ? tracked.stage
      : target.kind === 'phase'
        ? target.zone
        : undefined
  const rows = tasks.filter((t) => t.stage === phase)
  const chosen = tracked && tracked.stage !== 'Done' ? tracked : rows[0]
  return { phase, rows, chosen, index: Math.max(0, Math.min(2, rows.indexOf(chosen))) }
}

export function transition(view: FloorView, event: Event, tasks: Task[]): FloorView {
  switch (event.type) {
    case 'toggleQuiet':
      return { ...view, mode: view.mode === 'normal' ? 'quiet' : 'normal' }
    case 'home':
      return { ...view, target: { kind: 'floor' } }
    case 'step': {
      const { phase } = resolveView(view, tasks)
      if (!phase) return view
      const zone =
        sequence[(sequence.indexOf(phase) + event.by + sequence.length) % sequence.length]
      return transition(view, { type: 'select', zone }, tasks)
    }
    case 'select': {
      const { zone, worker } = event
      const task = tasks.find((t) => t.stage === zone && (worker === undefined || worker === t.id))
      if (worker !== undefined && !task) return view
      return { ...view, target: { kind: 'phase', zone, worker: task?.id } }
    }
  }
}

export function attention(task: Task, now: number) {
  if (task.stage === 'Done' || (task.stage === 'Review' && task.snooze && task.snooze > now)) return
  const state = runPhase(task)
  if (state === 'failed') return 'Failed'
  if (state === 'interrupted') return 'Interrupted'
  if (state === 'paused') return 'Paused'
  if (task.stage === 'Review' && !task.following) return 'Review due'
}

export function workload(tasks: Task[], now: number) {
  const active = tasks.filter((t) => runPhase(t) === 'live').length
  const queued = tasks.filter((t) => t.stage === 'Queued').length
  const pending = tasks.filter((t) => attention(t, now))
  return { active, queued, pending }
}
