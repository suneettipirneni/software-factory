import { useMemo, useRef, useState } from 'react'
import type { TeamFollow } from '../../shared/contracts'
import { stored, persist } from '../workspace/storage'
import { subscriptions, updateFollows } from './following'
import type { Update } from './feed'

export function useFollowing(repo: string) {
  const [rows, render] = useState(() => stored<TeamFollow[]>('teamFollows', []))
  const current = useRef(rows)
  function follow(root: Update, enabled: boolean) {
    const next = updateFollows(current.current, repo, root, enabled)
    if (next === current.current) return
    current.current = next
    render(next)
    persist('teamFollows', next)
  }
  const ids = useMemo(() => subscriptions(rows, repo), [rows, repo])
  return { ids, follow }
}
