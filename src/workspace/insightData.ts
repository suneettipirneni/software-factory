import {taskName} from '../tasks/identity.ts'
import type { Task, Stage } from '../tasks/types'

export const stages: Stage[] = ['Queued', 'Planning', 'Building', 'Testing', 'Review', 'Done']

export function summarize(t: Task) {
  const tools = t.entries.filter((e) => e.kind === 'tool')
  const diffs = t.entries.filter((e) => e.kind === 'diff')
  const failedCommands = tools.filter((e) => e.toolState === 'output-error').length
  const failed = !!t.outcome && ['failed', 'interrupted', 'stopped'].includes(t.outcome)
  return {
    id: t.id,
    title: t.title,
    project: t.repo,
    source: t.source,
    stage: t.stage,
    agent: taskName(t),
    seconds: t.seconds,
    outcome: t.outcome,
    decision: t.decision,
    commands: tools.length,
    failedCommands,
    files: new Set(diffs.map((e) => e.text)).size,
    checks: t.acceptance?.length || 0,
    verified: t.acceptance?.filter((c) => c.done).length || 0,
    evidence: !!t.evidence?.trim(),
    flagged: failed || failedCommands > 0 || t.decision === 'Changes requested',
  }
}
type Snapshot = ReturnType<typeof summarize>
export function totals(rows: Snapshot[]) {
  const groups = new Map<
    string,
    {
      name: string
      sessions: number
      approved: number
      flagged: number
      seconds: number
      commands: number
      errors: number
      edits: number
    }
  >()
  for (const row of rows) {
    const group = groups.get(row.agent) ?? {
      name: row.agent,
      sessions: 0,
      approved: 0,
      flagged: 0,
      seconds: 0,
      commands: 0,
      errors: 0,
      edits: 0,
    }
    group.sessions++
    if (row.decision === 'Approved') group.approved++
    if (row.flagged) group.flagged++
    group.seconds += row.seconds
    group.commands += row.commands
    group.errors += row.failedCommands
    group.edits += row.files
    groups.set(row.agent, group)
  }
  return Array.from(groups.values())
}

// Export metadata only. Raw prompts, file contents and review notes stay out.
export function downloadSummary(rows: Snapshot[]) {
  const data = JSON.stringify({ captured: new Date().toISOString(), sessions: rows }, null, 2)
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'factory-insights.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
