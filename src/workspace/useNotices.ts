import { useEffect, useMemo, useState } from 'react'
import type { Issue } from '../../shared/contracts'
import type { NoticeRow } from '../../shared/friction'
import { request, connected } from './storage'

export type FrictionItem = Issue & { notice?: NoticeRow['body'] }
type Feed = { phase: 'loading' | 'current' | 'retrying'; rows: NoticeRow[] }
export function useNotices(data: Issue[]) {
  const [feed, change] = useState<Feed>({ phase: 'loading', rows: [] })
  useEffect(() => {
    if (!connected) return
    let disposed = false,
      timer: number,
      after = 0
    async function refresh() {
      try {
        const rows = await request<NoticeRow[]>('notices', { after })
        if (disposed) return
        after = rows.at(-1)?.id ?? after
        change((prev) =>
          !rows.length && prev.phase === 'current'
            ? prev
            : { phase: 'current', rows: [...prev.rows, ...rows] },
        )
        timer = window.setTimeout(refresh, rows.length === 100 ? 0 : 3000)
      } catch {
        if (disposed) return
        change((prev) => ({ ...prev, phase: 'retrying' }))
        timer = window.setTimeout(refresh, 6000)
      }
    }
    void refresh()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [])
  const all = useMemo(() => {
    const edits = new Map(data.map((i) => [i.id, i]))
    const agentItems = feed.rows
      .map(({ id, body: notice }): FrictionItem => {
        const key = 'agent-' + id
        const edit = edits.get(key)
        edits.delete(key)
        return {
          id: key,
          repo: notice.repo,
          source: notice.source,
          priority: edit?.priority ?? notice.priority,
          done: edit?.done ?? false,
          owner: edit?.owner,
          fix: edit?.fix,
          resolution: edit?.resolution,
          notice,
          body: [notice.summary, notice.evidence, notice.suggestion].join('\n\n'),
        }
      })
      .reverse()
    return [...agentItems, ...edits.values()] as FrictionItem[]
  }, [data, feed.rows])
  return {
    retrying: feed.phase === 'retrying',
    all,
  }
}
