import { sessionCode } from '../../shared/sessionCode.ts'
import type { Task } from '../tasks/types'
import { commandLabel } from '../tasks/activity.ts'

// Keep every failed command in History. Only a completed independent review
// retires earlier failures. Reopening for manual review restores its safeguards.
export function pendingFailures(task: Task, evidence: ReturnType<typeof reviewEvidence>) {
  if (
    task.source === 'Codex' &&
    task.access === 'workspace-write' &&
    !task.goal &&
    !task.following &&
    task.stage === 'Done' &&
    task.outcome === 'completed' &&
    task.entries.at(-1)?.sessionReview === 'passed'
  ) {
    const start = task.entries.findLastIndex((e) => e.sessionReview === 'reviewing')
    if (
      start >= (task.base ?? 0) &&
      !task.entries.slice(start).some((e) => e.toolState === 'output-error' || e.verificationGap)
    )
      return 0
  }
  return evidence.filter((e) => e.failed).length
}

// Traverse this handoff chain only. Earlier cycles have different implementations.
export function reviewEvidence(task: Task, tasks: Task[]) {
  const sources = [task]
  let current = task
  while (task.goal && current.goalCycle && current.handoff?.previous && sources.length < 10) {
    const previous = tasks.find((t) => t.id === current.handoff?.previous)
    if (
      !previous ||
      previous.goal !== task.goal ||
      previous.goalCycle !== task.goalCycle ||
      sources.includes(previous)
    )
      break
    if (previous.goalRole !== 'Tester') break
    sources.push(previous)
    current = previous
  }
  const seen = new Set<string>()
  return sources
    .flatMap((t) =>
      t.entries
        .slice(t.base || 0)
        .flatMap((entry) => {
          if (
            entry.kind !== 'tool' &&
            !(entry.kind === 'status' && entry.toolState === 'output-error')
          )
            return []
          if (entry.toolState === 'input-available') return []
          const command = commandLabel(entry.text)
          const failed = entry.toolState === 'output-error'
          if (
            !failed &&
            (!entry.detail?.trim() ||
              !(
                t.goalRole === 'Tester' ||
                /(?:^|[\s;&|/])(?:--test|test|lint|check|verify|build|tsc|jest|vitest|pytest|typecheck|playwright|git\s+diff\s+--check)(?=$|[\s;&|:])/i.test(
                  command,
                )
              ))
          )
            return []
          const output = entry.detail?.trim() || 'Command failed without output'
          const source = sessionCode(t.id) + ' · ' + (t.profile || t.agent)
          const note = [
            source + (failed ? ' · Failed' : ''),
            command.slice(0, 240),
            output.length > 900 ? '…' + output.slice(-900) : output,
          ].join('\n')
          if (seen.has(note)) return []
          seen.add(note)
          return [{ command, output, failed, source, note }]
        })
        .reverse(),
    )
    .sort((a, b) => Number(b.failed) - Number(a.failed))
}
