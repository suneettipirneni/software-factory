import type { Task } from '../tasks/types'

// Keep workers in their seats when the operator cycles between them.
// A fourth session takes the last visible seat only while selected.
export function staffed(tasks: Task[], selected?: Task) {
  const slots: Partial<Record<Task['stage'], Task[]>> = {}
  for (const task of tasks) {
    if (task.stage === 'Queued' || task.stage === 'Done') continue
    const row = (slots[task.stage] ??= [])
    if (row.length < 3) row.push(task)
    else if (task.id === selected?.id) row[2] = task
  }
  return Object.values(slots).flatMap((row) => row.map((task, index) => ({ task, index })))
}
