import type { Task } from '../tasks/types.ts'

type Kind = 'pull' | 'issues'
export function canonicalLink(repo: string, kind: Kind, number: number) {
  return 'https://github.com/' + repo + '/' + kind + '/' + number
}

// Match a complete link in prose, a Markdown destination or an autolink.
// Never infer identity from #numbers, a local checkout name or a URL prefix.
const links =
  /(?:^|[\s(<\[{"'`])(https:\/\/github\.com\/[a-z0-9][\w-]{0,38}\/[a-z0-9_.-]{1,100}\/(?:issues|pull)\/[1-9]\d*)(?=$|[\s)>\]}"'`]|[.,;:!?](?=\s|$))/gi

export type SessionIndex = Map<string, Task[]>
export function indexSessions(tasks: Task[]): SessionIndex {
  const index: SessionIndex = new Map()
  for (const task of tasks) {
    const seen = new Set<string>()
    for (const entry of task.entries) {
      if (entry.kind !== 'user') continue
      for (const match of entry.text.matchAll(links)) {
        const url = match[1].toLowerCase()
        if (seen.has(url)) continue
        seen.add(url)
        const rows = index.get(url)
        if (rows) rows.push(task)
        else index.set(url, [task])
      }
    }
  }
  return index
}

export function relatedSessions(index: SessionIndex, repo: string, kind: Kind, numbers: number[]) {
  const sessions = new Map<number, Task>()
  const matched: number[] = []
  for (const number of numbers) {
    const rows = index.get(canonicalLink(repo, kind, number).toLowerCase())
    if (!rows?.length) continue
    matched.push(number)
    for (const task of rows) sessions.set(task.id, task)
  }
  return {
    sessions: [...sessions.values()],
    matched,
    scope: JSON.stringify([repo, kind, numbers, matched, [...sessions.keys()]]),
  }
}

export type Related = ReturnType<typeof relatedSessions>

export type Handoff = { phase: 'idle' } | { phase: 'confirming'; scope: string }
export const idle: Handoff = { phase: 'idle' }
// Draft creation is a one-shot action. Closing or changing the item (including
// its project-scoped matches) invalidates the previous consent.
export function handoff(
  state: Handoff,
  event: 'request' | 'cancel' | 'confirm',
  related: Related,
  disabled: boolean,
): Handoff | { phase: 'draft' } {
  if (disabled || event === 'cancel') return idle
  if (event === 'confirm')
    return state.phase === 'confirming' && state.scope === related.scope ? { phase: 'draft' } : idle
  if (state.phase !== 'idle') return state
  return related.sessions.length
    ? { phase: 'confirming', scope: related.scope }
    : { phase: 'draft' }
}
