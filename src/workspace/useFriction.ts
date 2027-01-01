import { useMemo, useState } from 'react'
import { useNotices } from './useNotices'
import { stored, persist } from './storage'
import type { Issue } from '../../shared/contracts'
import type { Task } from '../tasks/types'

export function useFriction(scope: string) {
  const [data, set] = useState(() => stored<Issue[]>('friction', []))
  const { all, retrying } = useNotices(data)
  const [focus, highlight] = useState<string>()
  const [source, draft] = useState<Task>()
  function save(issue: Issue) {
    const next = [issue, ...data.filter((i) => i.id !== issue.id)]
    set(next)
    persist('friction', next)
  }
  const items = useMemo(
    () => all.filter((i) => scope === 'All projects' || i.repo === scope),
    [all, scope],
  )
  return {
    scope,
    focus,
    highlight,
    retrying,
    items,
    source,
    draft,
    save,
  }
}
