import { sessionCode } from '../../shared/sessionCode.ts'
import { approved, blockers } from '../../shared/deliveries.ts'
import type { Task } from '../tasks/types.ts'
import type { Report } from './packages.ts'

export const handoffLimit = 24000
const ref = sessionCode

// Keep report membership independent of selection. Unchecking a prerequisite
// must never unblock a downstream delivery.
export function reportTasks(report: Report, tasks: Task[]) {
  return tasks
    .filter((t) => t.repo === report.repo && t.report === report.id)
    .sort((a, b) => a.id - b.id)
}

function deliveryStatus(t: Task, waiting: number[], replacement?: Task) {
  if (replacement) return ['Replaced', 'Follow ' + ref(replacement.id)]
  if (t.following || t.outcome === 'running') return ['Running', 'Wait for the current turn']
  if (t.outcome === 'failed') return ['Failed', 'Inspect the failure and queue a replacement']
  if (t.outcome === 'stopped' || t.outcome === 'interrupted')
    return ['Interrupted', 'Review partial work before retrying']
  if (waiting.length) return ['Blocked', 'Waiting for ' + waiting.map(ref).join(', ')]
  if (t.stage === 'Queued') return ['Queued', 'Review the prompt in Queue']
  if (t.decision === 'Changes requested') return ['Changes requested', 'Address the review notes']
  if (t.comments?.some((comment) => !comment.resolved)) return ['In review', 'Resolve open threads']
  const errors = t.entries.some(
    (entry, i) => i >= (t.base || 0) && entry.kind === 'tool' && entry.toolState === 'output-error',
  )
  if (errors && !t.failureNote?.trim()) return ['In review', 'Explain failed commands']
  if (!t.acceptance?.length) return ['In review', 'Define acceptance checks']
  if (t.acceptance.some((check) => !check.done)) return ['In review', 'Verify remaining checks']
  if (!t.evidence?.trim()) return ['In review', 'Attach verification evidence']
  if (approved(t)) return ['Approved', '']
  return ['In review', 'Review evidence and decide']
}

// A follow-up supersedes the earlier answer. File overlap still spans the
// whole session because edits from previous turns can remain in the checkout.
function describe(task: Task, tasks: Task[], replacement?: Task) {
  const waiting = blockers(task, tasks)
  const [status, next] = deliveryStatus(task, waiting, replacement)
  const summary = task.entries.findLast(
    (entry, index) => index >= (task.base || 0) && entry.kind === 'assistant' && !entry.streaming,
  )?.text
  return { task, status, next, summary }
}

export function combineDeliveries(report: Report, tasks: Task[], selection?: Set<number>) {
  const scoped = reportTasks(report, tasks)
  const replacements = new Map(
    scoped.filter((t) => t.replaces !== undefined).map((t) => [t.replaces, t]),
  )
  const rows = scoped.map((t) => describe(t, scoped, replacements.get(t.id)))
  const selected = rows.filter(({ task, status }) =>
    selection ? selection.has(task.id) : status !== 'Replaced',
  )
  const paths = new Map<string, Set<Task>>()
  for (const { task } of selected) {
    for (const entry of task.entries) {
      if (entry.kind !== 'diff') continue
      const name = entry.text.replace(/^(?:\.\/)+/, '')
      if (!name.trim()) continue
      const owners = paths.get(name) ?? new Set<Task>()
      owners.add(task)
      paths.set(name, owners)
    }
  }
  const overlaps = [...paths].filter(([, owners]) => owners.size > 1)
  const accepted = selected.filter((r) => r.status === 'Approved').length
  const readiness = !selected.length
    ? 'Select deliveries'
    : accepted !== selected.length
      ? 'Needs attention'
      : overlaps.length
        ? 'Review shared files'
        : 'All selected deliveries approved'
  return { rows, selected, accepted, readiness, overlaps }
}

// Treat model text and evidence as quoted data. A newline, image or heading
// inside an excerpt must not become active Markdown in the exported file.
function excerpt(text: string, limit: number) {
  const line = text.trim().replace(/\s+/g, ' ')
  const clipped =
    line.length > limit ? line.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…' : line
  return clipped.replace(/[\\`*_{}[\]<>|~]/g, '\\$&')
}

export function handoffMarkdown(report: Report, review: ReturnType<typeof combineDeliveries>) {
  const { selected, overlaps, readiness, accepted, rows } = review
  if (!selected.length) return ''
  let body = [
    '# Delivery handoff · ' + excerpt(report.title, 180),
    '',
    excerpt(report.repo, 180) +
      ' · ' +
      selected.length +
      ' of ' +
      rows.length +
      ' selected · ' +
      accepted +
      ' approved',
    '',
    '**' + readiness + '**',
  ].join('\n')
  if (overlaps.length) {
    body += '\n\n## Shared files\n\nCompare the recorded patches before integrating.'
    for (const [path, owners] of overlaps.slice(0, 8)) {
      const ids = [...owners].slice(0, 8).map((t) => ref(t.id))
      body +=
        '\n- ' +
        excerpt(path, 160) +
        ' · ' +
        ids.join(', ') +
        (owners.size > ids.length ? ' …' : '')
    }
    if (overlaps.length > 8) body += '\n- ' + (overlaps.length - 8) + ' more in Factory'
  }
  body += '\n\n## Deliveries'
  for (const [index, { task, status, next, summary }] of selected.entries()) {
    const checks = task.acceptance || []
    const lines = [
      '### ' + ref(task.id) + ' · ' + excerpt(task.title, 160),
      '',
      '- **' +
        status +
        '**' +
        (checks.length
          ? ' · ' + checks.filter((c) => c.done).length + '/' + checks.length + ' checks'
          : ''),
      summary && '- Result · ' + excerpt(summary, 420),
      '- Evidence · ' + (task.evidence?.trim() ? excerpt(task.evidence, 360) : 'None recorded'),
      task.failureNote?.trim() && '- Command review · ' + excerpt(task.failureNote, 200),
      task.decision === 'Changes requested' &&
        task.feedback &&
        '- Review · ' + excerpt(task.feedback, 200),
      next && '- [ ] ' + next,
    ]
    const section = '\n\n' + lines.filter(Boolean).join('\n')
    if (body.length + section.length > handoffLimit - 100) {
      body +=
        '\n\n**' +
        (selected.length - index) +
        ' deliveries omitted for length. Select fewer to include details.**'
      break
    }
    body += section
  }
  return body
}
