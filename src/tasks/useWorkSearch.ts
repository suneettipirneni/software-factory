import { useEffect, useRef, useState } from 'react'
import { searchSession, type Results } from './workSearch'
import type { Task } from './types'

export function useWorkSearch(rows: Task[], needle: string, scope: string) {
  const session = useRef<ReturnType<typeof searchSession> | undefined>(undefined)
  const [page, set] = useState<{ needle: string; scope: string; results: Results }>()
  useEffect(() => {
    const next = searchSession(needle, (results) => set({ needle, scope, results }))
    session.current = next
    set(undefined)
    return next.close
  }, [needle, scope])
  useEffect(() => session.current?.refresh(rows), [rows, needle, scope])
  const results = page?.needle === needle && page.scope === scope ? page.results : undefined
  const searching = !!needle && rows.length > 0 && !results
  return { searching, results }
}
