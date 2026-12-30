import type { Task, Entry } from './types.ts'
import { shellWrites } from '../../shared/shellWrites.ts'
import { isTestCommand, commandFeedback } from './activity.ts'

export function writtenFiles(entries: Entry[]) {
  const files = new Set<string>()
  for (const entry of entries) {
    if (entry.kind === 'diff') files.add(entry.text)
    if (
      entry.kind === 'tool' &&
      entry.toolState === 'output-available' &&
      entry.text.startsWith('Run  ')
    ) {
      for (const write of shellWrites(entry.text.slice(5))) files.add(write.path)
    }
  }
  return [...files]
}

export function runSummary(task: Task) {
  const entries = task.entries.slice(task.base ?? 0)
  const files = writtenFiles(entries)
  const plan = task.plan ?? []
  const completed = plan.filter((s) => s.status === 'completed').length
  const last = entries.findLast((e) => e.kind === 'tool' && isTestCommand(e.text))
  const result = last && commandFeedback(last)
  // A last result describes that invocation only. It cannot clear a prior
  // verification gap or attest to the full task.
  const checks =
    result?.phase === 'finished' && result.note && /^\d+ passed(?: · 0 failed)?$/.test(result.note)
      ? result.note
      : undefined
  return { files, plan, completed, checks }
}
