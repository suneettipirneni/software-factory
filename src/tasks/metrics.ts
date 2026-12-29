import type { Task } from './types'

export function metrics(task: Task) {
  const files = new Set<string>()
  let added = 0,
    removed = 0,
    tools = 0,
    failed = 0
  for (const e of task.entries) {
    if (e.kind === 'tool') {
      tools++
      if (e.toolState === 'output-error') failed++
    }
    if (e.kind !== 'diff') continue
    files.add(e.text)
    for (const line of e.detail?.split('\n') ?? []) {
      if (line.startsWith('+') && !line.startsWith('+++ ')) added++
      if (line.startsWith('-') && !line.startsWith('--- ')) removed++
    }
  }
  return { files: files.size, added, removed, tools, failed }
}
export function newest(a: Task, b: Task) {
  return (b.createdAt ?? 0) - (a.createdAt ?? 0) || b.id - a.id
}
