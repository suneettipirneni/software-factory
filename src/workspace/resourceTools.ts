import { belongsTo } from '../tasks/identity.ts'
import type { Task } from '../tasks/types.ts'
import type { RecordItem } from '../../shared/contracts.ts'

export const specialists: Pick<RecordItem, 'name' | 'body' | 'effort' | 'role' | 'expertise'>[] = [
  {
    name: 'Accessibility reviewer',
    role: 'Reviewer',
    expertise: ['Accessibility', 'Keyboard navigation', 'Responsive design'],
    effort: 'high',
    body: 'Trace the main user flow with keyboard navigation and reduced motion. Check focus order, accessible names, contrast and narrow layouts. Report each reproducible issue with its location, user impact and a specific recommendation. Do not edit files.',
  },
  {
    name: 'Performance engineer',
    role: 'Builder',
    expertise: ['Performance', 'Benchmarking'],
    effort: 'high',
    body: 'Define the representative workload and measure a baseline before proposing changes. Identify the costliest step. If edits are approved, isolate one improvement and repeat the measurement with the same inputs. Include trade-offs and raw timings.',
  },
  {
    name: 'Documentation writer',
    role: 'Builder',
    expertise: ['Documentation', 'Developer experience'],
    effort: 'medium',
    body: 'Read the implementation and existing guides. Write concise steps for someone using the feature for the first time. Include prerequisites, a runnable example, the expected result and recovery steps. Verify all paths and commands.',
  },
]

export function playbookFromSession(task: Task, agents: RecordItem[]) {
  const checks = task.acceptance?.map((check) => '- ' + check.text).join('\n')
  const steps = task.plan?.map((step, index) => index + 1 + '. ' + step.step).join('\n')
  return {
    repo: task.repo,
    name: task.title.slice(0, 62),
    profile: agents.find((agent) => belongsTo(task, agent))?.name || 'Builder',
    body: [
      task.instructions?.trim() || task.title,
      steps && 'Steps\n' + steps,
      checks && 'Acceptance criteria\n' + checks,
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

export function relatedSessions(item: RecordItem, tasks: Task[]) {
  return tasks
    .filter((task) => {
      if (task.source === 'Transcript' || (item.repo && item.repo !== task.repo)) return false
      switch (item.kind) {
        case 'Agents':
          return belongsTo(task, item)
        case 'Knowledge':
          return task.references?.includes(item.id)
        case 'Playbooks':
          return task.playbook === item.id
        case 'Automations':
          return task.automation?.id === item.id
      }
    })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}

export async function importReference(file: File) {
  if (!/\.(md|markdown|txt)$/i.test(file.name)) throw Error('Choose a Markdown or plain text file.')
  if (file.size > 48 * 1024)
    throw Error('Choose a document under 48 KB to leave room for instructions.')
  const body = await file.text()
  if (!body.trim()) throw Error('This file is empty.')
  if (/[\u0000\ufffd]/.test(body)) throw Error('Choose a UTF-8 text document.')
  const heading = body.match(/^#\s+(.+)$/m)?.[1]
  return { name: (heading || file.name.replace(/\.[^.]+$/, '')).trim().slice(0, 62), body }
}

function normalized(body: string) {
  return body.replace(/\r\n/g, '\n').trim()
}

export function matchingReference(records: RecordItem[], draft: RecordItem) {
  if (draft.kind !== 'Knowledge' || !draft.body.trim()) return
  const content = normalized(draft.body)
  return records.find(
    (r) => r.kind === 'Knowledge' && r.id !== draft.id && normalized(r.body) === content,
  )
}

export function exportMarkdown(record: RecordItem) {
  const url = URL.createObjectURL(new Blob([record.body], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = record.name.replace(/[^\p{L}\p{N}_ -]/gu, '_') + '.md'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
