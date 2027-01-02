import type { Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { Task } from '../tasks/types.ts'
import { commandPhase, isTestCommand } from '../tasks/activity.ts'

export type Step = {
  label: string
  at?: number
  state: 'action' | 'failed' | 'passed' | 'running' | 'finished'
}

// Only public worklog lines may supply issue labels. A new attempt starts a new trace.
export function issueSteps(rows: WorkUpdate[]) {
  const pending = new Map<string, Step[]>()
  const traces = new Map<WorkUpdate, Step[]>()
  for (const row of rows) {
    const key = row.stage + '/' + row.agent
    if (row.kind === 'started') {
      pending.delete(key)
      continue
    }
    if (row.kind === 'social' || row.kind === 'reply' || row.kind === 'reaction') continue
    const steps = pending.get(key) ?? []
    if (row.kind === 'action' || row.kind === 'passed' || row.kind === 'failed') {
      steps.push({ label: row.text, at: row.at, state: row.kind })
      pending.set(key, steps)
    } else {
      if (steps.length) traces.set(row, steps)
      pending.delete(key)
    }
  }
  for (const row of rows.slice().reverse()) {
    const key = row.stage + '/' + row.agent
    const steps = pending.get(key)
    if (steps && (row.kind === 'action' || row.kind === 'passed' || row.kind === 'failed')) {
      traces.set(row, steps)
      pending.delete(key)
    }
  }
  return traces
}

// Never project arguments, output, patches or previous turns into a room.
export function sessionSteps(task: Task): Step[] {
  if (task.source !== 'Codex' || task.side || !task.job) return []
  const steps: Step[] = []
  for (const entry of task.entries.slice(task.base || 0)) {
    if (entry.kind === 'diff') steps.push({ label: 'File changes', state: 'action' })
    if (entry.kind !== 'tool') continue
    const phase = commandPhase(entry)
    const tests = isTestCommand(entry.text)
    const name = tests ? 'Test command' : 'Command'
    if (phase === 'running' && task.following)
      steps.push({ state: 'running', label: tests ? 'Running tests' : 'Running a command' })
    else if (phase === 'failed' || phase === 'finished')
      steps.push({ state: phase, label: name + ' ' + phase })
    else steps.push({ state: 'action', label: name + ' · result unavailable' })
  }
  return steps
}

export function readingNow(
  ticket: Pick<Ticket, 'phase' | 'channelActivity'> | undefined,
  now: number,
) {
  if (ticket?.phase !== 'building' && ticket?.phase !== 'researching') return
  const read = ticket.channelActivity?.history?.at(-1)
  if (
    !read?.agent ||
    read.outcome !== 'reading' ||
    read.at > now ||
    (!read.human && !read.triggers.length)
  )
    return
  const expires = read.at + 90000
  if (now < expires) return { name: read.agent, expires }
}
